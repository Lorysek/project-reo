// Shared flat-shaded vertex-colour material.
import * as THREE from 'three';
import { injectCloudShadow } from '../shaders/cloudShadow.js';

export const matVC = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

matVC.onBeforeCompile = injectCloudShadow;
