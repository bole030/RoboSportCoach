<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import {
    FilesetResolver,
    PoseLandmarker,
    DrawingUtils,
    type Landmark,
  } from "@mediapipe/tasks-vision";

  let canvasEl: HTMLCanvasElement;
  let videoEl: HTMLVideoElement;
  let poseLandmarker: PoseLandmarker | undefined;
  let animationFrameId: number;
  let videoReady: boolean = false;

  // Svelte 5 state variables
  let good: boolean = $state(false);

  // Define a type for a 3D point, which matches the structure of a MediaPipe Landmark
  interface Point3D {
    x: number;
    y: number;
    z: number;
  }

  // Initialize state for joint positions
  let rShoulder: Point3D = $state({ x: 0, y: 0, z: 0 });
  let lShoulder: Point3D = $state({ x: 0, y: 0, z: 0 });
  let rElbow: Point3D = $state({ x: 0, y: 0, z: 0 });
  let lElbow: Point3D = $state({ x: 0, y: 0, z: 0 });
  let rWrist: Point3D = $state({ x: 0, y: 0, z: 0 });
  let lWrist: Point3D = $state({ x: 0, y: 0, z: 0 });
  let rHip: Point3D = $state({ x: 0, y: 0, z: 0 });
  let lHip: Point3D = $state({ x: 0, y: 0, z: 0 });
  let rKnee: Point3D = $state({ x: 0, y: 0, z: 0 });
  let lKnee: Point3D = $state({ x: 0, y: 0, z: 0 });

  // Initialize state for angles
  let angle_elbow_r: number = $state(0);
  let angle_elbow_l: number = $state(0);
  let angle_armpit_r: number = $state(0);
  let angle_armpit_l: number = $state(0);
  let angle_planck_r: number = $state(0);
  let angle_planck_l: number = $state(0);

  onMount(async () => {
    // --- Video and MediaPipe Initialization (Your original code was good here) ---
    videoEl = document.createElement("video");
    videoEl.autoplay = true;
    videoEl.playsInline = true;
    videoEl.muted = true;
    document.body.appendChild(videoEl);
    videoEl.style.display = "none";

    try {
      const vision = await FilesetResolver.forVisionTasks("/mediapipe-wasm");
      poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: `/models/pose_landmarker_full.task`,
          delegate: "GPU",
        },
        runningMode: "VIDEO",
        numPoses: 1, // Optimize for a single person
      });

      const stream = await navigator.mediaDevices.getUserMedia({
        facingMode: "environment",
        video: true });
      videoEl.srcObject = stream;

      videoEl.onloadedmetadata = async () => {
        await videoEl.play();
        videoReady = true;
        canvasEl.width = videoEl.videoWidth;
        canvasEl.height = videoEl.videoHeight;
        requestAnimationFrame(processFrame);
      };
    } catch (error) {
      console.error("Initialization Error:", error);
      alert("Failed to initialize. Check console for details.");
    }
  });

  onDestroy(() => {
    // --- Cleanup (Your original code was good here) ---
    if (animationFrameId) cancelAnimationFrame(animationFrameId);
    if (videoEl) {
      videoEl.pause();
      if (videoEl.srcObject) {
        (videoEl.srcObject as MediaStream)
          .getTracks()
          .forEach((track) => track.stop());
      }
    }
    poseLandmarker?.close();
  });

  // This function correctly calculates the 3D angle between three points.
  function calculateAngle(A: Point3D, B: Point3D, C: Point3D): number {
    const BA_x = A.x - B.x;
    const BA_y = A.y - B.y;
    const BA_z = A.z - B.z;

    const BC_x = C.x - B.x;
    const BC_y = C.y - B.y;
    const BC_z = C.z - B.z;

    const dotProduct = BA_x * BC_x + BA_y * BC_y + BA_z * BC_z;
    const magnitudeBA = Math.sqrt(BA_x ** 2 + BA_y ** 2 + BA_z ** 2);
    const magnitudeBC = Math.sqrt(BC_x ** 2 + BC_y ** 2 + BC_z ** 2);

    if (magnitudeBA === 0 || magnitudeBC === 0) return 0;

    let cosineAngle = dotProduct / (magnitudeBA * magnitudeBC);
    cosineAngle = Math.max(-1, Math.min(1, cosineAngle)); // Clamp for safety

    return Math.acos(cosineAngle) * (180 / Math.PI);
  }

  async function processFrame() {
    if (!poseLandmarker || !videoReady || videoEl.readyState < 2) {
      requestAnimationFrame(processFrame);
      return;
    }

    const result = await poseLandmarker.detectForVideo(
      videoEl,
      performance.now()
    );
    const ctx = canvasEl.getContext("2d")!;
    const draw = new DrawingUtils(ctx);

    ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    ctx.drawImage(videoEl, 0, 0, canvasEl.width, canvasEl.height);

    // Check if any poses were detected
    if (result.worldLandmarks && result.worldLandmarks.length > 0) {
      const worldLandmarks = result.worldLandmarks[0];
      const screenLandmarks = result.landmarks[0];

      // *** FIX: Assign point data using ONLY worldLandmarks for consistent 3D coordinates ***
      rShoulder = worldLandmarks[11];
      lShoulder = worldLandmarks[12];
      rElbow = worldLandmarks[13];
      lElbow = worldLandmarks[14];
      rWrist = worldLandmarks[15];
      lWrist = worldLandmarks[16];
      rHip = worldLandmarks[23];
      lHip = worldLandmarks[24];
      rKnee = worldLandmarks[25];
      lKnee = worldLandmarks[26];

      // Calculate all angles using the consistent 3D data
      angle_elbow_r = Math.round(calculateAngle(rShoulder, rElbow, rWrist));
      angle_elbow_l = Math.round(calculateAngle(lShoulder, lElbow, lWrist));
      angle_armpit_r = Math.round(calculateAngle(rElbow, rShoulder, rHip));
      angle_armpit_l = Math.round(calculateAngle(lElbow, lShoulder, lHip));
      angle_planck_r = Math.round(calculateAngle(rShoulder, rHip, rKnee));
      angle_planck_l = Math.round(calculateAngle(lShoulder, lHip, lKnee));

      // Use screenLandmarks for drawing on the 2D canvas
      draw.drawConnectors(screenLandmarks, PoseLandmarker.POSE_CONNECTIONS);
      draw.drawLandmarks(screenLandmarks, {
        radius: (data) => DrawingUtils.lerp(data.from!.z, -0.15, 0.1, 5, 1),
      });
    }

    animationFrameId = requestAnimationFrame(processFrame);
  }
</script>

<div class="absolute w-screen h-screen {good ? 'bg-green-700' : 'bg-zinc-800'}">
  <div class="flex flex-row justify-center">
    <div class="w-[50%] flex flex-col justify-center">
      <canvas bind:this={canvasEl} class="w-full"></canvas>
      <div class="w-full flex justify-center">
        <div class="flex flex-col text-white">
          {#if rWrist.y > rKnee.y && lWrist.y > lKnee.y}
            <p>Plank Pose Detected</p>
            {#if angle_armpit_r < 90 && angle_armpit_r > 40 && angle_armpit_l < 90 && angle_armpit_l > 40 && angle_planck_r < 190 && angle_planck_r > 160 && angle_planck_l < 190 && angle_planck_l > 160}
              <p class="text-green-400 font-bold">Correct Plank</p>
            {/if}
            <div class="grid grid-cols-2 gap-4">
              <div
                class={angle_armpit_r < 90 && angle_armpit_r > 40
                  ? "text-green-400"
                  : "text-red-400"}
              >
                Right Armpit: {angle_armpit_r}°
              </div>
              <div
                class={angle_armpit_l < 90 && angle_armpit_l > 40
                  ? "text-green-400"
                  : "text-red-400"}
              >
                Left Armpit: {angle_armpit_l}°
              </div>
              <div
                class={angle_planck_r < 190 && angle_planck_r > 160
                  ? "text-green-400"
                  : "text-red-400"}
              >
                Right Hip: {angle_planck_r}°
              </div>
              <div
                class={angle_planck_l < 190 && angle_planck_l > 160
                  ? "text-green-400"
                  : "text-red-400"}
              >
                Left Hip: {angle_planck_l}°
              </div>
            </div>
          {/if}
        </div>
      </div>
    </div>
  </div>
</div>

<style>
  canvas {
    max-width: 100%;
    height: auto;
    transform: scaleX(-1); /* Flip horizontally to create a mirror effect */
  }
</style>
