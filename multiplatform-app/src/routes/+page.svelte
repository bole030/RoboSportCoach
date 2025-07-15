<script lang="ts">
  import { onMount } from "svelte";
  import { TextToSpeech } from "@capacitor-community/text-to-speech";
  import {
    FilesetResolver,
    PoseLandmarker,
    HandLandmarker,
    DrawingUtils,
    type Landmark,
  } from "@mediapipe/tasks-vision";
  import { CapacitorHttp } from "@capacitor/core";
  import type { TrackedLandmarks, Point3D } from "./poses";
  import { stateMachine, initialState, AppState, type StateContext } from "./stateMachine";

  // --- Konstanten ---
  const PLANK_DURATION = 30; // 30 Sekunden

  // --- Zustandsvariablen ---
  let plankTimeRemaining: number = $state(PLANK_DURATION);

  // --- Timer & Gesten-Steuerung ---
  let countdownInterval: any = null; // NodeJS.Timeout ist im Browser nicht bekannt

  // ... andere Variablen bleiben gleich ...
  let canvasEl: HTMLCanvasElement;
  let videoEl: HTMLVideoElement;
  let poseLandmarker: PoseLandmarker | undefined;
  let handLandmarker: HandLandmarker | undefined;
  let drawUtils: DrawingUtils;
  
  // --- Core Application State ---
  let currentState: AppState = $state(initialState);
  let feedbackMessage: string = $state("Initializing...");
  let thumbDirection: 'up' | 'down' | 'left' | 'right' | 'none' = $state('none');

  // --- Raw Data State ---
  let landmarks: TrackedLandmarks = $state({} as TrackedLandmarks);
  let angles: { [key: string]: number } = $state({});

  // --- Control Variables ---
  let videoReady: boolean = false;
  let ttsTimeout: boolean = false;
  let httpTimeout: boolean = false;
  let thumbUpStartTime: number | null = null;
  const START_SIGNAL_DURATION = 3000; // 3 seconds

  onMount(() => {
    let animationFrameId: number;

    const initialize = async () => {
      videoEl = document.createElement("video");
      videoEl.autoplay = true;
      videoEl.playsInline = true;
      videoEl.muted = true;
      document.body.appendChild(videoEl);
      videoEl.style.display = "none";

      try {
        const vision = await FilesetResolver.forVisionTasks("/mediapipe-wasm");
        [poseLandmarker, handLandmarker] = await Promise.all([
          PoseLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: `/models/pose_landmarker_full.task`, delegate: "GPU" },
            runningMode: "VIDEO",
            numPoses: 1,
          }),
          HandLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: `/models/hand_landmarker.task`, delegate: "GPU" },
            runningMode: "VIDEO",
            numHands: 1, // Only need one hand for the start signal
          }),
        ]);
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        videoEl.srcObject = stream;
        videoEl.onloadedmetadata = () => {
          videoEl.play();
          videoReady = true;
          canvasEl.width = videoEl.videoWidth;
          canvasEl.height = videoEl.videoHeight;
          const ctx = canvasEl.getContext("2d")!;
          drawUtils = new DrawingUtils(ctx);
          animationFrameId = requestAnimationFrame(processFrame);
          
          // Trigger the onEnter for the very first state
          stateMachine[currentState].onEnter?.({ landmarks, angles, actions, isStartSignalHeld: false, isCountdownComplete: false});
        };
      } catch (error) { 
        console.error("Initialization Error:", error);
        alert("Failed to initialize camera. Please check permissions and console for details.");
      }
    };

    initialize();

    return () => { // Cleanup function
      if (animationFrameId) cancelAnimationFrame(animationFrameId);
      if (videoEl?.srcObject) (videoEl.srcObject as MediaStream).getTracks().forEach(track => track.stop());
      poseLandmarker?.close();
      handLandmarker?.close();
    };
  });

  function updateState(context: StateContext) {
    const currentStateDefinition = stateMachine[currentState];
    
    for (const transition of currentStateDefinition.transitions) {
      if (transition.condition(context)) {
        // onExit für den alten Zustand aufrufen
        currentStateDefinition.onExit?.(context);
        // Zustand wechsel
        currentState = transition.to;

        stateMachine[currentState].onEnter?.(context);
        break; 
      }else{
        
      }
    }
  }

  function processFrame(): void {
    if (!poseLandmarker || !handLandmarker || !videoReady || !drawUtils || videoEl.readyState < 2) {
      requestAnimationFrame(processFrame);
      return;
    }
    const now = performance.now();
    const poseResult = poseLandmarker.detectForVideo(videoEl, now);
    const handResult = handLandmarker.detectForVideo(videoEl, now);

    const ctx = canvasEl.getContext("2d")!;
    ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    ctx.drawImage(videoEl, 0, 0, canvasEl.width, canvasEl.height);
    
    let isStartSignalHeld = false;
    const isCountdownComplete = plankTimeRemaining <= 0;

    if (handResult.landmarks?.length > 0) {
        const thumbDirection = detectThumbDirection(handResult.landmarks[0]);
        
        // Daumen runter: Reset auslösen
        // if (thumbDirection === 'down') {
            // actions.resetWorkout();
        //     requestAnimationFrame(processFrame); // Loop fortsetzen
        //     return;
        // }

        // Daumen hoch: Startsignal-Logik
        if (currentState === AppState.WAITING_FOR_START_SIGNAL && thumbDirection === 'up') {
            if (thumbUpStartTime === null) {
                thumbUpStartTime = now; // Start the timer
            }
            if (now - thumbUpStartTime > START_SIGNAL_DURATION) {
                isStartSignalHeld = true;
            }
        } else {
            thumbUpStartTime = null; // Reset timer if thumb is not up
        }
    } else {
        thumbUpStartTime = null; // Reset timer if no hand is detected
    }

    // --- Posen-Erkennung & Zustands-Update ---
    if (poseResult.worldLandmarks?.length > 0) {
      const poseWorldLandmarks = poseResult.worldLandmarks[0];
      landmarks = {
        rShoulder: poseWorldLandmarks[11], lShoulder: poseWorldLandmarks[12],
        rElbow:    poseWorldLandmarks[13], lElbow:    poseWorldLandmarks[14],
        rWrist:    poseWorldLandmarks[15], lWrist:    poseWorldLandmarks[16],
        rHip:      poseWorldLandmarks[23], lHip:      poseWorldLandmarks[24],
        rKnee:     poseWorldLandmarks[25], lKnee:     poseWorldLandmarks[26],
      };
      
      angles = {
        angle_armpit_r: Math.round(calculateAngle(landmarks.rElbow, landmarks.rShoulder, landmarks.rHip)),
        angle_armpit_l: Math.round(calculateAngle(landmarks.lElbow, landmarks.lShoulder, landmarks.lHip)),
        angle_planck_r: Math.round(calculateAngle(landmarks.rShoulder, landmarks.rHip, landmarks.rKnee)),
        angle_planck_l: Math.round(calculateAngle(landmarks.lShoulder, landmarks.lHip, landmarks.lKnee)),
      };

      thumbDirection = handResult.landmarks?.length > 0 ? detectThumbDirection(handResult.landmarks[0]) : 'none';

      // Feed the current data into our state machine
      updateState({ landmarks, angles, actions, isStartSignalHeld, isCountdownComplete });

      // Drawing logic remains the same
      drawUtils.drawConnectors(poseResult.landmarks[0], PoseLandmarker.POSE_CONNECTIONS);
      drawUtils.drawLandmarks(poseResult.landmarks[0], { radius: 5 });
      handResult.landmarks?.forEach(hand => {
        drawUtils.drawConnectors(hand, HandLandmarker.HAND_CONNECTIONS);
        drawUtils.drawLandmarks(hand, { radius: 3, color: "#FFD700" });
      });
    } else if (currentState !== AppState.WAITING_FOR_START_SIGNAL){
        // If no landmarks are detected, we might want to transition back to IDLE
        if (currentState !== AppState.IDLE) {
            currentState = AppState.IDLE;
            stateMachine[currentState].onEnter?.({ landmarks, angles, actions, isStartSignalHeld: false, isCountdownComplete });
        }
    } else {
        // This handles the case where no body is detected, but we are still waiting for the thumb signal
        updateState({ landmarks, angles, actions, isStartSignalHeld, isCountdownComplete });
    }
    requestAnimationFrame(processFrame);
  }

  // --- Actions & Helpers ---
  // These are passed into the state machine context
  const actions = {
    speak: (text: string) => {
      if (ttsTimeout) return;
      feedbackMessage = text; // Update UI message
      ttsTimeout = true;
      TextToSpeech.speak({ text, lang: "de-DE" }).catch(console.error);
      setTimeout(() => (ttsTimeout = false), 1000);
    },
    sendSignal: (colorCode: 1 | 3) => {
      if (httpTimeout) return;
      httpTimeout = true;
      CapacitorHttp.get({ url: `http://192.168.204.235:443/color?c=${colorCode}` }).catch(e => console.error("Http request failed", e));
      setTimeout(() => (httpTimeout = false), 1000);
    },
    startTimer: () => {
      if (countdownInterval) return; // Verhindern, dass mehrere Intervalle laufen
      countdownInterval = setInterval(() => {
        plankTimeRemaining -= 1;
      }, 1000);
    },
    pauseTimer: () => {
      clearInterval(countdownInterval);
      countdownInterval = null;
    },
    resetWorkout: () => {
      actions.pauseTimer();
      plankTimeRemaining = PLANK_DURATION;
      currentState = AppState.WAITING_FOR_START_SIGNAL;
      stateMachine[currentState].onEnter?.({ 
          landmarks, angles, actions, isStartSignalHeld: false, isCountdownComplete: false 
      });
    },
  };

  function calculateAngle(A: Point3D, B: Point3D, C: Point3D): number {
    const v1 = { x: A.x - B.x, y: A.y - B.y, z: A.z - B.z };
    const v2 = { x: C.x - B.x, y: C.y - B.y, z: C.z - B.z };
    const dotProduct = v1.x * v2.x + v1.y * v2.y + v1.z * v2.z;
    const mag1 = Math.sqrt(v1.x ** 2 + v1.y ** 2 + v1.z ** 2);
    const mag2 = Math.sqrt(v2.x ** 2 + v2.y ** 2 + v2.z ** 2);
    if (mag1 === 0 || mag2 === 0) return 0;
    const cosineAngle = Math.max(-1, Math.min(1, dotProduct / (mag1 * mag2)));
    return Math.acos(cosineAngle) * (180 / Math.PI);
  }

  function detectThumbDirection(handLandmarks: Landmark[]): 'up' | 'down' | 'left' | 'right' {
    const thumbTip = handLandmarks[4];
    const indexMcp = handLandmarks[5];
    const dx = thumbTip.x - indexMcp.x;
    const dy = thumbTip.y - indexMcp.y;
    return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy < 0 ? 'up' : 'down');
  }

</script>

<div class="absolute w-screen h-screen {currentState === AppState.PLANK_CORRECT ? 'bg-green-700' : 'bg-zinc-800'} transition-colors duration-500">
  <div class="w-full h-full flex flex-row">
    <canvas bind:this={canvasEl} class="w-[80%] h-auto object-contain"></canvas>
    <div class="w-[20%] flex flex-col justify-between p-4 text-white">
        <div>
            <h2 class="text-2xl font-bold mb-4">Status</h2>
            <p class="p-2 rounded-lg {currentState.includes('ERROR') ? 'bg-red-500/50' : 'bg-blue-500/50'}">
                {currentState}
            </p>
            
            {#if currentState !== AppState.WAITING_FOR_START_SIGNAL && currentState !== AppState.IDLE}
              <h2 class="text-2xl font-bold mt-6 mb-2">Countdown</h2>
              <p class="text-5xl font-mono text-center p-2 rounded-lg bg-black/30">
                {plankTimeRemaining}s
              </p>
            {/if}

            <h2 class="text-2xl font-bold mt-6 mb-4">Feedback</h2>
            <p class="text-lg">{feedbackMessage}</p>
        </div>
        
        <div class="text-lg">
            Thumb: <span class="font-bold capitalize">{thumbDirection}</span>
        </div>
    </div>
  </div>
</div>

<style>
  canvas {
    transform: scaleX(-1);
  }
  progress {
    appearance: none;
  }
  progress::-webkit-progress-bar {
    background-color: #eee;
    border-radius: 2px;
    box-shadow: 0 2px 5px rgba(0, 0, 0, 0.25) inset;
  }
  progress::-webkit-progress-value {
    background-color: #4ade80; /* green-400 */
    border-radius: 2px; 
    transition: width 0.1s ease;
  }
</style>