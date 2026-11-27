import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';

const API_BASE = 'http://127.0.0.1:8000';

// 1. Scene, Camera & Renderer Setup
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x161923);

const gridHelper = new THREE.GridHelper(10, 20, 0x333a4d, 0x222736);
scene.add(gridHelper);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(3, 2.5, 4);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(window.devicePixelRatio);
document.getElementById('canvas-container').appendChild(renderer.domElement);

// 2. OrbitControls
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;

// 3. Studio Lighting
const ambientLight = new THREE.AmbientLight(0xffffff, 0.9);
scene.add(ambientLight);

const dirLight1 = new THREE.DirectionalLight(0x00ff88, 1.3);
dirLight1.position.set(5, 8, 5);
scene.add(dirLight1);

const dirLight2 = new THREE.DirectionalLight(0x4da6ff, 0.9);
dirLight2.position.set(-5, 3, -5);
scene.add(dirLight2);

// 4. Active 3D Object State
let activeModel = null;
let autoRotate = true;
let wireframeMode = false;

const metadataBox = document.getElementById('metadata-box');
const downloadLink = document.getElementById('download-link');
const savedSelect = document.getElementById('saved-models-select');
const hfTokenInput = document.getElementById('hf-token');

function setActiveModel(object3D) {
  if (activeModel) scene.remove(activeModel);

  object3D.traverse((child) => {
    if (child.isMesh && child.material) {
      child.material.side = THREE.DoubleSide;
    }
  });

  const box = new THREE.Box3().setFromObject(object3D);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const scale = 2.5 / maxDim;

  object3D.scale.multiplyScalar(scale);
  object3D.position.sub(center.multiplyScalar(scale));
  object3D.position.y += (size.y * scale) / 2;

  applyWireframe(object3D, wireframeMode);
  scene.add(object3D);
  activeModel = object3D;
}

function applyWireframe(object3D, enabled) {
  object3D.traverse((child) => {
    if (child.isMesh && child.material) {
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => (m.wireframe = enabled));
      } else {
        child.material.wireframe = enabled;
      }
    }
  });
}

function loadModelFromURL(url, filename) {
  const ext = filename.split('.').pop().toLowerCase();
  if (ext === 'glb' || ext === 'gltf') {
    new GLTFLoader().load(url, (gltf) => setActiveModel(gltf.scene));
  } else if (ext === 'obj') {
    new OBJLoader().load(url, (obj) => setActiveModel(obj));
  }
  downloadLink.href = url;
  downloadLink.download = filename;
  downloadLink.style.display = 'block';
}

// Initial Calibration Cube
const initMesh = new THREE.Mesh(
  new THREE.BoxGeometry(1.5, 1.5, 1.5),
  new THREE.MeshStandardMaterial({ color: 0x007acc, roughness: 0.3, metalness: 0.7 })
);
setActiveModel(initMesh);

// 5. Saved Server Models Library + Delete
async function refreshSavedModels() {
  try {
    const res = await fetch(`${API_BASE}/list-models/`);
    const data = await res.json();
    savedSelect.innerHTML = '<option value="">-- Load Saved Server Asset --</option>';
    data.models.forEach((m) => {
      const opt = document.createElement('option');
      opt.value = m.url;
      opt.textContent = m.filename;
      savedSelect.appendChild(opt);
    });
  } catch (e) {
    console.warn('Could not load saved models list');
  }
}
refreshSavedModels();

savedSelect.addEventListener('change', (e) => {
  const url = e.target.value;
  if (!url) return;
  const filename = e.target.options[e.target.selectedIndex].text;
  loadModelFromURL(url, filename);
  metadataBox.innerHTML = `<strong>Loaded from Library:</strong> ${filename}`;
});

document.getElementById('delete-model-btn').addEventListener('click', async () => {
  const idx = savedSelect.selectedIndex;
  if (idx <= 0) {
    metadataBox.innerHTML = `<strong>Notice:</strong> Select a saved model from the dropdown first.`;
    return;
  }
  const filename = savedSelect.options[idx].text;
  try {
    const res = await fetch(`${API_BASE}/delete-model/${encodeURIComponent(filename)}`, {
      method: 'DELETE',
    });
    const data = await res.json();
    if (data.deleted) {
      metadataBox.innerHTML = `<strong>Deleted Asset:</strong> ${filename}`;
      refreshSavedModels();
    }
  } catch (err) {
    metadataBox.innerHTML = `<strong>Error:</strong> Could not delete asset.`;
  }
});

// 6. AI Text-to-3D Generation
document.getElementById('generate-btn').addEventListener('click', async () => {
  const prompt = document.getElementById('ai-prompt').value.trim();
  if (!prompt) {
    metadataBox.innerHTML = `<strong>Notice:</strong> Enter a text prompt first (e.g., "sci-fi ring").`;
    return;
  }

  metadataBox.innerHTML = `<strong>Synthesizing 3D Mesh:</strong> "${prompt}"...`;
  const formData = new FormData();
  formData.append('prompt', prompt);
  formData.append('hf_token', hfTokenInput.value.trim());

  try {
    const res = await fetch(`${API_BASE}/generate-text-to-3d/`, {
      method: 'POST',
      body: formData,
    });
    const data = await res.json();

    metadataBox.innerHTML = `
      <strong>Prompt:</strong> ${data.prompt}<br />
      <strong>Engine:</strong> ${data.engine}<br />
      <strong>Model ID:</strong> ${data.model_id}
    `;
    loadModelFromURL(data.model_url, `ai_text_${data.model_id}.glb`);
    refreshSavedModels();
  } catch (err) {
    metadataBox.innerHTML = `<strong>Error:</strong> Could not reach FastAPI server on port 8000.`;
  }
});

// 7. Image-to-3D AI Converter
document.getElementById('image-to-3d-upload').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (!file) return;

  metadataBox.innerHTML = `<strong>Converting 2D Image to 3D:</strong> ${file.name}...`;
  const formData = new FormData();
  formData.append('image', file);
  formData.append('hf_token', hfTokenInput.value.trim());

  try {
    const res = await fetch(`${API_BASE}/generate-image-to-3d/`, {
      method: 'POST',
      body: formData,
    });
    const data = await res.json();

    metadataBox.innerHTML = `
      <strong>Source Image:</strong> ${data.source_image}<br />
      <strong>Engine:</strong> ${data.engine}<br />
      <strong>Model ID:</strong> ${data.model_id}
    `;
    loadModelFromURL(data.model_url, `ai_img3d_${data.model_id}.glb`);
    refreshSavedModels();
  } catch (err) {
    metadataBox.innerHTML = `<strong>Error:</strong> Image-to-3D conversion failed.`;
  }
});

// 8. Local File Upload
document.getElementById('model-upload').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (!file) return;

  metadataBox.innerHTML = `<strong>Uploading:</strong> ${file.name}...`;
  const formData = new FormData();
  formData.append('file', file);

  try {
    const res = await fetch(`${API_BASE}/upload-model/`, {
      method: 'POST',
      body: formData,
    });
    const data = await res.json();

    metadataBox.innerHTML = `
      <strong>File:</strong> ${data.original_filename}<br />
      <strong>Model ID:</strong> ${data.model_id}<br />
      <strong>SHA-256:</strong> ${data.source_hash.slice(0, 20)}...
    `;
    loadModelFromURL(data.model_url, data.original_filename);
    refreshSavedModels();
  } catch (err) {
    metadataBox.innerHTML = `<strong>Warning:</strong> Backend offline (rendering locally only).`;
    loadModelFromURL(URL.createObjectURL(file), file.name);
  }
});

// 9. Studio Lighting, Background & Viewport Toggles
document.getElementById('lighting-preset').addEventListener('change', (e) => {
  const mode = e.target.value;
  if (mode === 'cyber') {
    ambientLight.intensity = 0.9;
    dirLight1.color.setHex(0x00ff88);
    dirLight1.intensity = 1.3;
    dirLight2.color.setHex(0x4da6ff);
    dirLight2.intensity = 0.9;
  } else if (mode === 'studio') {
    ambientLight.intensity = 1.3;
    dirLight1.color.setHex(0xffffff);
    dirLight1.intensity = 1.4;
    dirLight2.color.setHex(0xe2e8f0);
    dirLight2.intensity = 0.8;
  } else if (mode === 'sunset') {
    ambientLight.intensity = 0.85;
    dirLight1.color.setHex(0xff9e44);
    dirLight1.intensity = 1.5;
    dirLight2.color.setHex(0x7c4dff);
    dirLight2.intensity = 1.0;
  }
});

document.getElementById('bg-preset').addEventListener('change', (e) => {
  scene.background = new THREE.Color(parseInt(e.target.value, 16));
});

const rotateBtn = document.getElementById('toggle-rotate');
rotateBtn.addEventListener('click', () => {
  autoRotate = !autoRotate;
  rotateBtn.textContent = `Auto-Rotate: ${autoRotate ? 'ON' : 'OFF'}`;
  rotateBtn.classList.toggle('active', autoRotate);
});

const wireBtn = document.getElementById('toggle-wireframe');
wireBtn.addEventListener('click', () => {
  wireframeMode = !wireframeMode;
  wireBtn.textContent = `Wireframe: ${wireframeMode ? 'ON' : 'OFF'}`;
  wireBtn.classList.toggle('active', wireframeMode);
  if (activeModel) applyWireframe(activeModel, wireframeMode);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

function animate() {
  requestAnimationFrame(animate);
  if (activeModel && autoRotate) {
    activeModel.rotation.y += 0.008;
  }
  controls.update();
  renderer.render(scene, camera);
}

animate();