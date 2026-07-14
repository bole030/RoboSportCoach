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
  const PLANK_DURATION = 30;
  const START_SIGNAL_DURATION = 3000;
  const REMINDER_DELAY = 5000;
  const sideNormal = { x: 1, y: 0, z: 0 }; // Normale für 360°-Winkel

  // --- Zustandsvariablen ---
  let currentState: AppState = $state(initialState);
  let feedbackMessage: string = $state("Initialisiere...");
  let plankTimeRemaining: number = $state(PLANK_DURATION);

  // --- Timer & Gesten-Steuerung ---
  let countdownInterval: any = null;
  let thumbUpStartTime: number | null = null;
  let timeEnteredState: number = $state(0);
  let hasGivenReminder: boolean = $state(false);
  
  // --- Rohdaten & Kontrollvariablen ---
  let landmarks: TrackedLandmarks = $state({} as TrackedLandmarks);
  let angles: { [key: string]: number } = $state({});
  let videoReady: boolean = false;
  let ttsTimeout: boolean = false;
  let httpTimeout: boolean = false;

  // --- HTML & MediaPipe-Variablen ---
  let canvasEl: HTMLCanvasElement;
  let videoEl: HTMLVideoElement;
  let poseLandmarker: PoseLandmarker | undefined;
  let handLandmarker: HandLandmarker | undefined;
  let drawUtils: DrawingUtils;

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
            runningMode: "VIDEO", numPoses: 1,
          }),
          HandLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: `/models/hand_landmarker.task`, delegate: "GPU" },
            runningMode: "VIDEO", numHands: 1,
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
          timeEnteredState = performance.now();
          animationFrameId = requestAnimationFrame(processFrame);
          
          // Initiales onEnter für den Start-State ausführen
          stateMachine[currentState].onEnter?.({ landmarks, angles, actions, isStartSignalHeld: false, isCountdownComplete: false });
        };
      } catch (error) { 
        console.error("Initialization Error:", error);
        alert("Kamera konnte nicht initialisiert werden. Bitte Berechtigungen prüfen.");
      }
    };
    initialize();

    return () => {
      if (animationFrameId) cancelAnimationFrame(animationFrameId);
      if (videoEl?.srcObject) (videoEl.srcObject as MediaStream).getTracks().forEach(track => track.stop());
      poseLandmarker?.close();
      handLandmarker?.close();
      actions.pauseTimer();
    };
  });

  /**
   * MODIFIZIERT: Sendet jetzt bei jedem Fehlerzustand automatisch ein rotes Signal.
   * Die Sprachansagen kommen weiterhin aus den onEnter-Hooks der State Machine.
   */
  // Ersetze die komplette updateState-Funktion hiermit:

// Ersetze die komplette updateState-Funktion hiermit:

function updateState(context: StateContext) {
  let stateHasChanged = true;
  let maxLoops = 10; // SICHERUNG: Verhindert Endlosschleifen

  while (stateHasChanged && maxLoops > 0) {
    stateHasChanged = false;
    maxLoops--; // Zähler bei jeder Iteration verringern

    const currentDef = stateMachine[currentState];

    for (const transition of currentDef.transitions) {
      if (transition.condition(context)) {
        if (currentState !== transition.to) {
          // --- Zustand wechselt ---
          currentDef.onExit?.(context);
          currentState = transition.to;
          
          timeEnteredState = performance.now();
          hasGivenReminder = false;
          
          if (currentState.toString().includes('ERROR')) {
            actions.sendSignal(3);
          }
          
          stateMachine[currentState].onEnter?.(context);

          // Da sich der Zustand geändert hat, signalisieren wir, dass die Schleife weiterlaufen soll.
          stateHasChanged = true;
          break;
        }
      }
    }
  }

  // NEU: Warnung ausgeben, falls die Schleife ihr Limit erreicht hat.
  // Das hilft bei der Fehlersuche, falls die Zustandslogik instabil ist.
  if (maxLoops <= 0) {
    console.warn(
      "State machine loop limit reached. The state logic might be unstable.",
      "Final state:", currentState
    );
  }
}

  /**
   * KORRIGIERT: Die Logik wurde korrigiert, damit Erinnerungen
   * nur nach der eingestellten Verzögerung (REMINDER_DELAY) ausgegeben werden.
   */
  function handleReminder(context: StateContext) {
    if (hasGivenReminder || !timeEnteredState) return;
    const timeInCurrentState = performance.now() - timeEnteredState;
    if (timeInCurrentState > REMINDER_DELAY) {
      stateMachine[currentState].onStay?.(context);
      hasGivenReminder = true;
    }
  }

  function processFrame(): void {
    if (!videoEl || !drawUtils || !videoReady || !poseLandmarker || !handLandmarker || videoEl.readyState < 2) {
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
        if (currentState === AppState.WAITING_FOR_START_SIGNAL && thumbDirection === 'up') {
            if (thumbUpStartTime === null) { thumbUpStartTime = now; }
            if (now - thumbUpStartTime > START_SIGNAL_DURATION) isStartSignalHeld = true;
        } else {
            thumbUpStartTime = null;
        }
    } else {
        thumbUpStartTime = null;
    }

    const context: StateContext = {
      landmarks: {} as TrackedLandmarks,
      angles: {},
      actions,
      isStartSignalHeld,
      isCountdownComplete
    };

    if (poseResult.worldLandmarks?.length > 0) {
      const worldLandmarks = poseResult.worldLandmarks[0];
      const screenLandmarks = poseResult.landmarks[0];

      context.landmarks = {
        rShoulder: worldLandmarks[11], lShoulder: worldLandmarks[12],
        rElbow:    worldLandmarks[13], lElbow:    worldLandmarks[14],
        rWrist:    worldLandmarks[15], lWrist:    worldLandmarks[16],
        rHip:      worldLandmarks[23], lHip:      worldLandmarks[24],
        rKnee:     worldLandmarks[25], lKnee:     worldLandmarks[26],
      };
      context.angles = {
        angle_armpit_r: Math.round(calculateAngle(context.landmarks.rElbow, context.landmarks.rShoulder, context.landmarks.rHip, sideNormal)),
        angle_planck_r: Math.round(calculateAngle(context.landmarks.rShoulder, context.landmarks.rHip, context.landmarks.rKnee, sideNormal)),
        angle_planck_l: Math.round(calculateAngle(context.landmarks.lShoulder, context.landmarks.lHip, context.landmarks.lKnee, sideNormal)),
      };
      
      drawUtils.drawConnectors(screenLandmarks, PoseLandmarker.POSE_CONNECTIONS);
      drawUtils.drawLandmarks(screenLandmarks, { radius: 5 });

      if (handResult.landmarks) {
        for (const handLandmarks of handResult.landmarks) {
          drawUtils.drawConnectors(handLandmarks, HandLandmarker.HAND_CONNECTIONS, { color: "#FFFFFF", lineWidth: 2 });
          drawUtils.drawLandmarks(handLandmarks, { color: "#FFD700", radius: 4 });
        }
      }
    }
    
    updateState(context);
    handleReminder(context);
    
    requestAnimationFrame(processFrame);
  }

  const actions = {
    speak: (text: string, isReminder: boolean = false) => {
      if (ttsTimeout) return;
      feedbackMessage = text;
      ttsTimeout = true;
      TextToSpeech.speak({ text, lang: "de-DE" }).catch(console.error);
      setTimeout(() => { ttsTimeout = false; }, 4000);
    },
    sendSignal: (colorCode: 1 | 3) => {
      if (httpTimeout) return;
      httpTimeout = true;
      CapacitorHttp.get({ url: `http://192.168.204.235:443/color?c=${colorCode}` }).catch(e => console.error("Http request failed", e));
      setTimeout(() => { httpTimeout = false; }, 4000);
    },
    startTimer: () => {
      if (countdownInterval) return;
      countdownInterval = setInterval(() => {
        if (plankTimeRemaining > 0) plankTimeRemaining -= 1;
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
          landmarks: {} as TrackedLandmarks, angles: {}, actions, isStartSignalHeld: false, isCountdownComplete: false 
      });
    },
  };

  function calculateAngle(A: Point3D, B: Point3D, C: Point3D, planeNormal: Point3D): number {
    const v1 = { x: A.x - B.x, y: A.y - B.y, z: A.z - B.z };
    const v2 = { x: C.x - B.x, y: C.y - B.y, z: C.z - B.z };
    const dotProduct = v1.x * v2.x + v1.y * v2.y + v1.z * v2.z;
    const mag1 = Math.sqrt(v1.x ** 2 + v1.y ** 2 + v1.z ** 2);
    const mag2 = Math.sqrt(v2.x ** 2 + v2.y ** 2 + v2.z ** 2);
    if (mag1 === 0 || mag2 === 0) return 0;
    const cosineAngle = Math.max(-1, Math.min(1, dotProduct / (mag1 * mag2)));
    const angle = Math.acos(cosineAngle) * (180 / Math.PI);
    const crossProduct = {
        x: v1.y * v2.z - v1.z * v2.y,
        y: v1.z * v2.x - v1.x * v2.z,
        z: v1.x * v2.y - v1.y * v2.x
    };
    const orientationDot = crossProduct.x * planeNormal.x + crossProduct.y * planeNormal.y + crossProduct.z * planeNormal.z;
    if (orientationDot < 0) {
      return 360 - angle;
    } else {
      return angle;
    }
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
            <h2 class="text-2xl font-bold mb-2">Status</h2>
            <p class="p-2 rounded-lg {String(currentState).includes('ERROR') ? 'bg-red-500/50' : 'bg-blue-500/50'}">
                {currentState}
            </p>
            
            {#if currentState !== AppState.WAITING_FOR_START_SIGNAL && currentState !== AppState.IDLE}
              <h2 class="text-2xl font-bold mt-6 mb-2">Countdown</h2>
              <p class="text-5xl font-mono text-center p-2 rounded-lg bg-black/30">
                {plankTimeRemaining}s
              </p>
            {/if}

            <h2 class="text-2xl font-bold mt-6 mb-2">Feedback</h2>
            <p class="text-lg">{feedbackMessage}</p>
        </div>
    </div>
  </div>
</div>

<style>
  canvas {
    transform: scaleX(-1);
  }
</style>