from fastapi import FastAPI, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import hashlib
import os
import io
import requests
import trimesh
import numpy as np
from PIL import Image
from datetime import datetime

app = FastAPI(title="Unified 3D AI Platform API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

UPLOAD_DIR = "models_storage"
os.makedirs(UPLOAD_DIR, exist_ok=True)
app.mount("/models", StaticFiles(directory=UPLOAD_DIR), name="models")

@app.get("/")
def read_root():
    return {"status": "online", "platform": "Unified 3D AI Platform"}

@app.post("/upload-model/")
async def upload_3d_model(file: UploadFile = File(...)):
    contents = await file.read()
    file_hash = hashlib.sha256(contents).hexdigest()
    file_ext = os.path.splitext(file.filename)[1].lower()

    saved_name = f"{file_hash[:12]}_{file.filename}"
    save_path = os.path.join(UPLOAD_DIR, saved_name)
    with open(save_path, "wb") as f:
        f.write(contents)

    return {
        "model_id": file_hash[:12],
        "original_filename": file.filename,
        "model_url": f"http://127.0.0.1:8000/models/{saved_name}",
        "source_hash": file_hash,
        "geometry_format": file_ext.replace(".", "").upper(),
        "file_size_bytes": len(contents),
        "created_at": datetime.utcnow().isoformat()
    }

@app.post("/generate-text-to-3d/")
async def generate_text_to_3d(
    prompt: str = Form(...),
    hf_token: str = Form("")
):
    model_id = hashlib.sha256(f"{prompt}_{datetime.utcnow()}".encode()).hexdigest()[:12]
    filename = f"ai_text_{model_id}.glb"
    save_path = os.path.join(UPLOAD_DIR, filename)
    engine_used = "Local Procedural Synthesizer"

    if hf_token.strip():
        try:
            api_url = "https://api-inference.huggingface.co/models/openai/shap-e"
            headers = {"Authorization": f"Bearer {hf_token.strip()}"}
            response = requests.post(api_url, headers=headers, json={"inputs": prompt}, timeout=45)
            if response.status_code == 200 and len(response.content) > 500:
                with open(save_path, "wb") as f:
                    f.write(response.content)
                engine_used = "Hugging Face Cloud AI (Shap-E)"
        except Exception:
            pass

    if not os.path.exists(save_path):
        prompt_lower = prompt.lower()
        if "sphere" in prompt_lower or "planet" in prompt_lower or "orb" in prompt_lower:
            mesh = trimesh.creation.icosphere(subdivisions=3, radius=1.2)
        elif "torus" in prompt_lower or "ring" in prompt_lower or "donut" in prompt_lower:
            mesh = trimesh.creation.torus(major_radius=1.2, minor_radius=0.4)
        elif "cylinder" in prompt_lower or "pillar" in prompt_lower or "tower" in prompt_lower:
            mesh = trimesh.creation.cylinder(radius=0.8, height=2.2)
        else:
            mesh = trimesh.creation.capsule(height=1.5, radius=0.7)
        mesh.export(save_path)

    return {
        "model_id": model_id,
        "prompt": prompt,
        "engine": engine_used,
        "model_url": f"http://127.0.0.1:8000/models/{filename}",
        "geometry_format": "GLB",
        "created_at": datetime.utcnow().isoformat()
    }

@app.post("/generate-image-to-3d/")
async def generate_image_to_3d(
    image: UploadFile = File(...),
    hf_token: str = Form("")
):
    img_bytes = await image.read()
    model_id = hashlib.sha256(img_bytes).hexdigest()[:12]
    filename = f"ai_img3d_{model_id}.glb"
    save_path = os.path.join(UPLOAD_DIR, filename)
    engine_used = "Local Depth-Relief 3D Extruder"

    if hf_token.strip():
        try:
            api_url = "https://api-inference.huggingface.co/models/stabilityai/TripoSR"
            headers = {"Authorization": f"Bearer {hf_token.strip()}"}
            response = requests.post(api_url, headers=headers, data=img_bytes, timeout=60)
            if response.status_code == 200 and len(response.content) > 500:
                with open(save_path, "wb") as f:
                    f.write(response.content)
                engine_used = "Hugging Face Cloud AI (TripoSR)"
        except Exception:
            pass

    if not os.path.exists(save_path):
        pil_img = Image.open(io.BytesIO(img_bytes)).convert("L").resize((64, 64))
        depth = np.asarray(pil_img, dtype=np.float32) / 255.0

        vertices = []
        faces = []
        rows, cols = depth.shape
        for r in range(rows):
            for c in range(cols):
                x = (c / (cols - 1) - 0.5) * 2.5
                y = (0.5 - r / (rows - 1)) * 2.5
                z = depth[r, c] * 0.65
                vertices.append([x, y, z])

        for r in range(rows - 1):
            for c in range(cols - 1):
                i0 = r * cols + c
                i1 = i0 + 1
                i2 = (r + 1) * cols + c
                i3 = i2 + 1
                faces.append([i0, i2, i1])
                faces.append([i1, i2, i3])

        mesh = trimesh.Trimesh(vertices=np.array(vertices), faces=np.array(faces))
        mesh.export(save_path)

    return {
        "model_id": model_id,
        "source_image": image.filename,
        "engine": engine_used,
        "model_url": f"http://127.0.0.1:8000/models/{filename}",
        "geometry_format": "GLB",
        "created_at": datetime.utcnow().isoformat()
    }

@app.get("/list-models/")
def list_stored_models():
    files = os.listdir(UPLOAD_DIR)
    return {
        "count": len(files),
        "models": [
            {"filename": f, "url": f"http://127.0.0.1:8000/models/{f}"}
            for f in files if f.endswith((".glb", ".gltf", ".obj"))
        ]
    }

@app.delete("/delete-model/{filename}")
def delete_stored_model(filename: str):
    safe_name = os.path.basename(filename)
    file_path = os.path.join(UPLOAD_DIR, safe_name)
    if os.path.exists(file_path):
        os.remove(file_path)
        return {"deleted": True, "filename": safe_name}
    return {"deleted": False, "detail": "File not found"}