import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { AppMode } from '../types';

// Thresholds
const PINCH_THRESHOLD = 0.05;
const GESTURE_COOLDOWN_MS = 800; // Prevent rapid switching

const HandTracker: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const { setMode, setCameraRotation, mode, setHandDetected, photos, setZoomPhotoIndex } = useStore();
  const [streamStarted, setStreamStarted] = useState(false);
  const [status, setStatus] = useState("Initializing Vision...");
  
  const lastVideoTime = useRef(-1);
  const handLandmarkerRef = useRef<any>(null);
  const lastGestureTimeRef = useRef<number>(0);

  useEffect(() => {
    let intervalId: any;
    let isMounted = true;

    const initMediaPipe = async () => {
      // Wait for vision to be available in window (from CDN)
      if (!window.vision) {
        return false;
      }

      const vision = window.vision;
      
      try {
        const filesetResolver = await vision.FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.0/wasm"
        );

        if (!isMounted) return true;

        handLandmarkerRef.current = await vision.HandLandmarker.createFromOptions(filesetResolver, {
          baseOptions: {
            modelAssetPath: `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`,
            delegate: "GPU"
          },
          runningMode: "VIDEO",
          numHands: 1
        });
        
        setStatus("Starting Camera...");
        await startWebcam();
        if (isMounted) setStatus("");
        return true;
      } catch (e) {
        console.error("MediaPipe Init Error:", e);
        if (isMounted) setStatus("Error: Check Camera Permission");
        return false;
      }
    };

    // Retry initialization until successful
    const attemptInit = async () => {
      if (handLandmarkerRef.current) return;
      const success = await initMediaPipe();
      if (success && intervalId) {
         clearInterval(intervalId);
      }
    };

    intervalId = setInterval(attemptInit, 1000);
    attemptInit();

    return () => {
      isMounted = false;
      clearInterval(intervalId);
    };
  }, []);

  const startWebcam = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ 
            video: { 
                width: 640, 
                height: 480,
                facingMode: "user" 
            } 
        });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.addEventListener("loadeddata", () => {
             setStreamStarted(true);
          });
        }
      } catch (err) {
        console.error("Error accessing webcam:", err);
        setStatus("Camera Denied");
      }
  };

  useEffect(() => {
    let animationFrameId: number;

    const detect = () => {
      if (videoRef.current && handLandmarkerRef.current && streamStarted) {
        let startTimeMs = performance.now();
        if (videoRef.current.currentTime !== lastVideoTime.current) {
          lastVideoTime.current = videoRef.current.currentTime;
          
          try {
            const results = handLandmarkerRef.current.detectForVideo(videoRef.current, startTimeMs);

            if (results.landmarks && results.landmarks.length > 0) {
                setHandDetected(true);
                const landmarks = results.landmarks[0];
                processGestures(landmarks);
            } else {
                setHandDetected(false);
            }
          } catch(e) {
              console.warn("Detection error", e);
          }
        }
      }
      animationFrameId = requestAnimationFrame(detect);
    };

    detect();
    return () => cancelAnimationFrame(animationFrameId);
  }, [streamStarted, mode, photos.length]);

  const processGestures = (landmarks: any[]) => {
    const now = Date.now();
    
    // 1. Calculate finger states
    const wrist = landmarks[0];
    const tips = [8, 12, 16, 20];
    const pips = [6, 10, 14, 18];
    
    let extendedCount = 0;
    tips.forEach((tipIdx, i) => {
      const pipIdx = pips[i];
      const distTip = Math.hypot(landmarks[tipIdx].x - wrist.x, landmarks[tipIdx].y - wrist.y);
      const distPip = Math.hypot(landmarks[pipIdx].x - wrist.x, landmarks[pipIdx].y - wrist.y);
      if (distTip > distPip + 0.02) extendedCount++;
    });

    // Thumb check
    const thumbTip = landmarks[4];
    const thumbBase = landmarks[2];
    const pinkyBase = landmarks[17];
    const distThumb = Math.hypot(thumbTip.x - pinkyBase.x, thumbTip.y - pinkyBase.y);
    const distThumbBase = Math.hypot(thumbBase.x - pinkyBase.x, thumbBase.y - pinkyBase.y);
    if (distThumb > distThumbBase) extendedCount++;

    // 2. Detect Pinch
    const pinchDist = Math.hypot(landmarks[4].x - landmarks[8].x, landmarks[4].y - landmarks[8].y);
    const isPinching = pinchDist < PINCH_THRESHOLD;

    // 3. Centroid for rotation
    const centroidX = landmarks[9].x; 
    const centroidY = landmarks[9].y;

    // --- LOGIC ---
    // Only switch modes if cooldown passed
    const canSwitch = (now - lastGestureTimeRef.current) > GESTURE_COOLDOWN_MS;

    // FIST (Close Tree)
    // 0 or 1 finger extended
    if (extendedCount <= 1 && !isPinching) {
       if (mode !== AppMode.TREE && canSwitch) {
           setMode(AppMode.TREE);
           lastGestureTimeRef.current = now;
       }
    }

    // OPEN PALM (Scatter)
    // 4 or 5 fingers
    if (extendedCount >= 4) {
      if (mode !== AppMode.SCATTER && canSwitch) {
          setMode(AppMode.SCATTER);
          lastGestureTimeRef.current = now;
      }
    }

    // ROTATION (In Scatter mode) - Continuous, no cooldown needed
    if (mode === AppMode.SCATTER) {
      const rotX = (0.5 - centroidX) * 4; 
      const rotY = (0.5 - centroidY) * 2;
      setCameraRotation(rotX, rotY);
    }

    // GRAB (Zoom Photo)
    if (isPinching) {
       if ((mode === AppMode.SCATTER || mode === AppMode.TREE) && canSwitch) {
         if (mode !== AppMode.ZOOM) {
            setMode(AppMode.ZOOM);
            if (photos.length > 0) {
               const nextIndex = Math.floor(Math.random() * photos.length);
               setZoomPhotoIndex(nextIndex);
            } else {
               // Cycle placeholders if no photos
               const nextIndex = Math.floor(Math.random() * 6);
               setZoomPhotoIndex(nextIndex);
            }
            lastGestureTimeRef.current = now;
         }
       }
    }
  };

  return (
    <div className="fixed bottom-4 left-4 z-50 pointer-events-none">
      <div className="relative rounded-xl overflow-hidden border-2 border-metallicGold shadow-lg shadow-gold/20 w-32 h-24 bg-black">
         <video 
           ref={videoRef} 
           autoPlay 
           muted 
           playsInline
           className="w-full h-full object-cover transform -scale-x-100 opacity-80"
         />
         {status && (
           <div className="absolute inset-0 flex items-center justify-center text-xs text-metallicGold text-center p-1 bg-black/60 font-serif">
             {status}
           </div>
         )}
      </div>
    </div>
  );
};

export default HandTracker;