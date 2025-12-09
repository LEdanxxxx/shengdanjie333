import React, { useMemo, useRef, useLayoutEffect, Suspense } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '../store';
import { AppMode } from '../types';

// Constants
const PARTICLE_COUNT = 300;
const TREE_HEIGHT = 5;
const TREE_RADIUS_BASE = 2.5;

// Geometries
const sphereGeo = new THREE.SphereGeometry(0.12, 16, 16);
const boxGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);

// Materials
const goldMaterial = new THREE.MeshStandardMaterial({
  color: '#d4af37',
  roughness: 0.2,
  metalness: 0.9,
  emissive: '#d4af37',
  emissiveIntensity: 0.2
});
const redMaterial = new THREE.MeshStandardMaterial({
  color: '#8a1c1c',
  roughness: 0.4,
  metalness: 0.4,
  emissive: '#500',
  emissiveIntensity: 0.1
});

interface ParticleData {
  id: number;
  treePos: THREE.Vector3;
  scatterPos: THREE.Vector3;
  currentPos: THREE.Vector3;
  rotationSpeed: THREE.Vector3;
}

const TreeParticles: React.FC = () => {
  const { mode, cameraRotation } = useStore();
  const groupRef = useRef<THREE.Group>(null);
  
  // Create randomized data once
  const particles = useMemo(() => {
    const temp: ParticleData[] = [];
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      // Tree Calculation (Cone)
      const y = (Math.random() * TREE_HEIGHT) - (TREE_HEIGHT / 2);
      const hNorm = 1 - ((y + TREE_HEIGHT/2) / TREE_HEIGHT);
      const r = hNorm * TREE_RADIUS_BASE;
      const theta = Math.random() * Math.PI * 2;
      
      const treeX = r * Math.cos(theta);
      const treeZ = r * Math.sin(theta);

      // Scatter Calculation (Sphere/Cloud)
      const scatterR = 4 + Math.random() * 3;
      const thetaS = Math.random() * Math.PI * 2;
      const phiS = Math.acos(2 * Math.random() - 1);
      
      const scatterX = scatterR * Math.sin(phiS) * Math.cos(thetaS);
      const scatterY = scatterR * Math.sin(phiS) * Math.sin(thetaS);
      const scatterZ = scatterR * Math.cos(phiS);

      temp.push({
        id: i,
        treePos: new THREE.Vector3(treeX, y, treeZ),
        scatterPos: new THREE.Vector3(scatterX, scatterY, scatterZ),
        currentPos: new THREE.Vector3(treeX, y, treeZ),
        rotationSpeed: new THREE.Vector3(
          Math.random() * 0.02, 
          Math.random() * 0.02, 
          Math.random() * 0.02
        )
      });
    }
    return temp;
  }, []);

  // Refs for Instanced Meshes
  const goldRef = useRef<THREE.InstancedMesh>(null);
  const redRef = useRef<THREE.InstancedMesh>(null);

  // Helper object for matrix calculations
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame((state, delta) => {
    if (!goldRef.current || !redRef.current) return;

    // Apply Camera Rotation influence from Hand Tracker
    if (groupRef.current) {
      groupRef.current.rotation.y = THREE.MathUtils.lerp(groupRef.current.rotation.y, cameraRotation.x, 0.05);
      groupRef.current.rotation.x = THREE.MathUtils.lerp(groupRef.current.rotation.x, cameraRotation.y, 0.05);
    }

    let goldIdx = 0;
    let redIdx = 0;

    particles.forEach((p, i) => {
      let target: THREE.Vector3;

      if (mode === AppMode.TREE) {
        target = p.treePos;
      } else {
        target = p.scatterPos;
      }
      
      // Lerp position
      const speed = mode === AppMode.ZOOM ? 2 : 3; 
      p.currentPos.lerp(target, delta * speed);

      // Add idle float in scatter mode
      if (mode !== AppMode.TREE) {
         p.currentPos.y += Math.sin(state.clock.elapsedTime + p.id) * 0.005;
      }

      dummy.position.copy(p.currentPos);
      
      // Rotate individually
      dummy.rotation.x += p.rotationSpeed.x;
      dummy.rotation.y += p.rotationSpeed.y;
      dummy.rotation.z += p.rotationSpeed.z;
      
      dummy.updateMatrix();

      // Distribute between Gold Spheres and Red Cubes
      if (i % 2 === 0 && goldIdx < PARTICLE_COUNT / 2) {
        goldRef.current!.setMatrixAt(goldIdx++, dummy.matrix);
      } else if (redIdx < PARTICLE_COUNT / 2) {
        redRef.current!.setMatrixAt(redIdx++, dummy.matrix);
      }
    });

    goldRef.current.instanceMatrix.needsUpdate = true;
    redRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <group ref={groupRef}>
      <instancedMesh ref={goldRef} args={[sphereGeo, goldMaterial, PARTICLE_COUNT / 2]} castShadow receiveShadow />
      <instancedMesh ref={redRef} args={[boxGeo, redMaterial, PARTICLE_COUNT / 2]} castShadow receiveShadow />
      <PhotoCloud />
    </group>
  );
};

const PhotoCloud: React.FC = () => {
    const { photos, mode, zoomPhotoIndex } = useStore();
    // Changed to Object3D to support Groups (Frames)
    const photoMeshes = useRef<(THREE.Object3D | null)[]>([]);

    // If no photos, use placeholders
    const displayPhotos = useMemo(() => {
        if (photos.length > 0) return photos;
        // Generate placeholders
        return Array.from({ length: 6 }).map((_, i) => ({
             id: `placeholder-${i}`,
             url: `https://picsum.photos/400/400?random=${i}`
        }));
    }, [photos]);

    // Ensure refs are clean when data changes
    useLayoutEffect(() => {
        photoMeshes.current = photoMeshes.current.slice(0, displayPhotos.length);
    }, [displayPhotos]);

    // Calculate positions for photos
    const photoPositions = useMemo(() => {
        return displayPhotos.map((_, i) => {
            const y = (Math.random() * TREE_HEIGHT * 0.8) - (TREE_HEIGHT / 2) + 0.5;
            const hNorm = 1 - ((y + TREE_HEIGHT/2) / TREE_HEIGHT);
            const r = hNorm * TREE_RADIUS_BASE + 0.2; 
            const theta = (Math.PI * 2 / displayPhotos.length) * i;
            
            return {
                tree: new THREE.Vector3(r * Math.cos(theta), y, r * Math.sin(theta)),
                scatter: new THREE.Vector3(
                    (Math.random() - 0.5) * 8, 
                    (Math.random() - 0.5) * 6, 
                    (Math.random() - 0.5) * 4
                )
            };
        });
    }, [displayPhotos]);

    useFrame((state, delta) => {
        displayPhotos.forEach((_, i) => {
            const mesh = photoMeshes.current[i];
            const posData = photoPositions[i];

            // Safety check
            if (!mesh || !posData) return;

            const isZoomTarget = mode === AppMode.ZOOM && i === (zoomPhotoIndex % displayPhotos.length);
            
            let targetPos: THREE.Vector3;
            let targetRot: THREE.Quaternion = new THREE.Quaternion();
            let targetScale = 1;

            if (isZoomTarget) {
                // Zoom target position
                targetPos = new THREE.Vector3(0, 0, 3.5);
                targetScale = 3.5;
                targetRot.setFromEuler(new THREE.Euler(0, 0, 0));
            } else if (mode === AppMode.TREE) {
                targetPos = posData.tree;
                const dummy = new THREE.Object3D();
                dummy.position.copy(targetPos);
                dummy.lookAt(0, targetPos.y, 0); 
                dummy.rotation.y += Math.PI;
                targetRot.setFromEuler(dummy.rotation);
                targetScale = 1;
            } else {
                // Scatter
                targetPos = posData.scatter;
                // Use a cloned vector to avoid mutating the memoized posData directly in calculation
                const driftPos = targetPos.clone();
                driftPos.y += Math.sin(state.clock.elapsedTime + i) * 0.002;
                
                targetPos = driftPos;

                targetRot.setFromEuler(new THREE.Euler(
                     state.clock.elapsedTime * 0.1 + i, 
                     state.clock.elapsedTime * 0.1, 
                     0
                ));
                targetScale = 1;
            }

            mesh.position.lerp(targetPos, delta * 3);
            mesh.quaternion.slerp(targetRot, delta * 3);
            mesh.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), delta * 3);
            
            if (isZoomTarget) {
                 mesh.lookAt(state.camera.position);
            }
        });
    });

    return (
        <>
            {displayPhotos.map((photo, i) => (
                <Suspense key={photo.id} fallback={<PlaceholderFrame index={i} refCallback={(el) => (photoMeshes.current[i] = el)} />}>
                    <PhotoItem 
                        url={photo.url} 
                        index={i}
                        refCallback={(el) => (photoMeshes.current[i] = el)}
                    />
                </Suspense>
            ))}
        </>
    );
};

interface PhotoItemProps {
    url: string;
    index: number;
    refCallback: (el: THREE.Object3D | null) => void;
}

const PhotoItem: React.FC<PhotoItemProps> = ({ url, refCallback }) => {
    const texture = useLoader(THREE.TextureLoader, url);
    texture.colorSpace = THREE.SRGBColorSpace;
    
    return (
        <group ref={refCallback}>
            {/* The Photo with white matte border */}
            <mesh position={[0,0,0.01]} castShadow receiveShadow>
                <planeGeometry args={[0.7, 0.7]} />
                <meshStandardMaterial 
                    map={texture} 
                    side={THREE.DoubleSide}
                    roughness={0.2}
                />
            </mesh>
            
             {/* Backing Board (White Matte) */}
             <mesh position={[0,0,0]} castShadow>
                <boxGeometry args={[0.75, 0.75, 0.02]} />
                <meshStandardMaterial color="#fffff0" roughness={0.8} />
             </mesh>

            {/* The Gold Frame */}
            <mesh position={[0, 0, -0.02]} castShadow>
                <boxGeometry args={[0.85, 0.85, 0.05]} />
                <meshStandardMaterial 
                    color="#d4af37" 
                    metalness={0.9} 
                    roughness={0.1} 
                    envMapIntensity={2}
                />
            </mesh>
            
            {/* Ornate corners top/bottom */}
            <mesh position={[0, 0.42, 0]}>
                <boxGeometry args={[0.9, 0.05, 0.08]} />
                <meshStandardMaterial color="#b8860b" metalness={1} roughness={0.2} />
            </mesh>
             <mesh position={[0, -0.42, 0]}>
                <boxGeometry args={[0.9, 0.05, 0.08]} />
                <meshStandardMaterial color="#b8860b" metalness={1} roughness={0.2} />
            </mesh>
            <mesh position={[0.42, 0, 0]}>
                <boxGeometry args={[0.05, 0.9, 0.08]} />
                <meshStandardMaterial color="#b8860b" metalness={1} roughness={0.2} />
            </mesh>
             <mesh position={[-0.42, 0, 0]}>
                <boxGeometry args={[0.05, 0.9, 0.08]} />
                <meshStandardMaterial color="#b8860b" metalness={1} roughness={0.2} />
            </mesh>
        </group>
    );
}

const PlaceholderFrame: React.FC<{ index: number, refCallback: (el: THREE.Object3D | null) => void }> = ({ index, refCallback }) => {
    return (
         <group ref={refCallback}>
            <mesh position={[0, 0, 0]}>
                <boxGeometry args={[0.8, 0.8, 0.05]} />
                <meshStandardMaterial color="#222" metalness={0.5} roughness={0.5} />
            </mesh>
            <mesh position={[0, 0, 0.03]}>
                 <boxGeometry args={[0.7, 0.7, 0.01]} />
                 <meshStandardMaterial color="#333" emissive="#111" />
            </mesh>
         </group>
    )
}

export default TreeParticles;