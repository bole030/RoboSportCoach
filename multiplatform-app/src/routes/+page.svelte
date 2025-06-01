<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import {
    FilesetResolver,
    PoseLandmarker,
    DrawingUtils,
    type NormalizedLandmark,
  } from "@mediapipe/tasks-vision";

  let canvasEl: HTMLCanvasElement;
  let videoEl: HTMLVideoElement;
  let poseLandmarker: PoseLandmarker | undefined;
  let animationFrameId: number;
  let videoReady: boolean = false; // New state to track if video is truly ready

  let positions: NormalizedLandmark[] = $state([]);

  let good: boolean = $state(false);

  onMount(async () => {
    videoEl = document.createElement("video");
    videoEl.autoplay = true;
    videoEl.playsInline = true;
    videoEl.muted = true; // Mute the video to help with autoplay policies
    document.body.appendChild(videoEl);
    videoEl.style.display = "none"; // Hide if you only want canvas output

    try {
      console.log("Loading MediaPipe vision tasks...");
      const vision = await FilesetResolver.forVisionTasks("/mediapipe-wasm");
      console.log("Creating PoseLandmarker...");
      poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: "/models/pose_landmarker_full.task",
          delegate: "GPU",
        },
        runningMode: "VIDEO",
      });
      console.log("PoseLandmarker loaded.");

      try {
        console.log("Requesting camera access...");
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
        });
        videoEl.srcObject = stream;

        await new Promise<void>((resolve) => {
          videoEl.onloadedmetadata = () => {
            console.log("Video metadata loaded.");
            resolve();
          };
        });

        await videoEl.play();
        videoReady = true;
      } catch (err) {
        console.error("Camera access or video playback error:", err);
        alert(
          "Could not access camera or play video. Please ensure camera permissions are granted and try again."
        );
        return;
      }

      canvasEl.width = videoEl.videoWidth;
      canvasEl.height = videoEl.videoHeight;
      console.log(`Canvas size set to: ${canvasEl.width}x${canvasEl.height}`);

      if (videoReady) {
        console.log("Starting video processing loop...");
        animationFrameId = requestAnimationFrame(processFrame);
      }
    } catch (error) {
      console.error(
        "Error during MediaPipe initialization or model loading:",
        error
      );
      alert("Failed to load necessary components. Check console for details.");
    }
  });

  onDestroy(() => {
    console.log("Cleaning up resources...");
    if (animationFrameId) {
      cancelAnimationFrame(animationFrameId);
    }
    if (videoEl) {
      videoEl.pause();
      if (videoEl.srcObject) {
        (videoEl.srcObject as MediaStream)
          .getTracks()
          .forEach((track) => track.stop());
        videoEl.srcObject = null;
      }
      if (videoEl.parentNode) {
        videoEl.parentNode.removeChild(videoEl);
      }
    }
    if (poseLandmarker) {
      poseLandmarker.close();
    }
    console.log("Cleanup complete.");
  });

  interface Point3D {
    x: number;
    y: number;
    z: number;
  }

  let point1: Point3D = $state({
    x: 0,
    y: 0,
    z: 0,
  });
  let point2: Point3D = $state({
    x: 0,
    y: 0,
    z: 0,
  });
  let point3: Point3D = $state({
    x: 0,
    y: 0,
    z: 0,
  });
  let point4: Point3D = $state({
    x: 0,
    y: 0,
    z: 0,
  });
  let point5: Point3D = $state({
    x: 0,
    y: 0,
    z: 0,
  });
  let point6: Point3D = $state({
    x: 0,
    y: 0,
    z: 0,
  });
  let anglel: number = $state(0);
  let angler: number = $state(0);

  function calculateAngle(A: Point3D, B: Point3D, C: Point3D): number {
    // Create vectors BA and BC
    const BA_x = A.x - B.x;
    const BA_y = A.y - B.y;
    const BA_z = A.z - B.z;

    const BC_x = C.x - B.x;
    const BC_y = C.y - B.y;
    const BC_z = C.z - B.z;

    // Calculate dot product: BA · BC
    const dotProduct = BA_x * BC_x + BA_y * BC_y + BA_z * BC_z;

    // Calculate magnitudes (lengths) of vectors
    const magnitudeBA = Math.sqrt(BA_x * BA_x + BA_y * BA_y + BA_z * BA_z);
    const magnitudeBC = Math.sqrt(BC_x * BC_x + BC_y * BC_y + BC_z * BC_z);

    // Handle cases where one of the magnitudes is zero (points are identical)
    if (magnitudeBA === 0 || magnitudeBC === 0) {
      return 0.0;
    }

    // Calculate cosine of the angle
    let cosineAngle = dotProduct / (magnitudeBA * magnitudeBC);

    // Clamp cosineAngle to the valid range [-1, 1] to prevent NaN from Math.acos
    // due to floating point inaccuracies
    cosineAngle = Math.max(-1, Math.min(1, cosineAngle));

    // Calculate angle in radians and convert to degrees
    const angleRadians = Math.acos(cosineAngle);
    const angleDegrees = angleRadians * (180 / Math.PI);

    return angleDegrees;
  }
  function calculateAngle2D(A: Point3D, B: Point3D, C: Point3D): number {
    // Create vectors BA and BC
    const BA_x = A.x - B.x;
    const BA_y = A.y - B.y;

    const BC_x = C.x - B.x;
    const BC_y = C.y - B.y;

    // Calculate dot product: BA · BC
    const dotProduct = BA_x * BC_x + BA_y * BC_y;

    // Calculate magnitudes (lengths) of vectors
    const magnitudeBA = Math.sqrt(BA_x * BA_x + BA_y * BA_y);
    const magnitudeBC = Math.sqrt(BC_x * BC_x + BC_y * BC_y);

    // Handle cases where one of the magnitudes is zero (points are identical)
    if (magnitudeBA === 0 || magnitudeBC === 0) {
      return 0.0;
    }

    // Calculate cosine of the angle
    let cosineAngle = dotProduct / (magnitudeBA * magnitudeBC);

    // Clamp cosineAngle to the valid range [-1, 1] to prevent NaN from Math.acos
    // due to floating point inaccuracies
    cosineAngle = Math.max(-1, Math.min(1, cosineAngle));

    // Calculate angle in radians and convert to degrees
    const angleRadians = Math.acos(cosineAngle);
    const angleDegrees = angleRadians * (180 / Math.PI);

    return angleDegrees;
  }

  async function processFrame() {
    if (poseLandmarker && videoReady && videoEl.readyState >= 2) {
      const now = performance.now();
      const result = await poseLandmarker.detectForVideo(videoEl, now);

      const ctx = canvasEl.getContext("2d")!;
      ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
      ctx.drawImage(videoEl, 0, 0, canvasEl.width, canvasEl.height);

      const draw = new DrawingUtils(ctx);
      if (result.landmarks) {
        for (const landmarks of result.landmarks) {
          positions = landmarks;
          if (positions[11]) {
            point1.x = positions[11].x;
            point1.y = positions[11].y;
            point1.z = positions[11].z;
          }
          if (positions[13]) {
            point2.x = positions[13].x;
            point2.y = positions[13].y;
            point2.z = positions[13].z;
          }
          if (positions[15]) {
            point3.x = positions[15].x;
            point3.y = positions[15].y;
            point3.z = positions[15].z;
          }
          if (positions[12]) {
            point4.x = positions[12].x;
            point4.y = positions[12].y;
            point4.z = positions[12].z;
          }
          if (positions[14]) {
            point5.x = positions[14].x;
            point5.y = positions[14].y;
            point5.z = positions[14].z;
          }
          if (positions[16]) {
            point6.x = positions[16].x;
            point6.y = positions[16].y;
            point6.z = positions[16].z;
          }
          anglel = Math.round(calculateAngle2D(point1, point2, point3));
          angler = Math.round(calculateAngle2D(point4, point5, point6));

          if (anglel < 50 || angler < 50) good = true;
          else good = false;
          draw.drawConnectors(landmarks, PoseLandmarker.POSE_CONNECTIONS);
          draw.drawLandmarks(landmarks, {
            radius: (data) => DrawingUtils.lerp(data.from!.z, -0.15, 0.1, 5, 1),
          });
        }
      }
    } else {
      // Log if conditions aren't met, to help debug why it's not processing
      console.log(
        "Waiting for video/landmarker to be ready. Current state: ",
        "landmarker:",
        !!poseLandmarker,
        "videoReady:",
        videoReady,
        "readyState:",
        videoEl ? videoEl.readyState : "N/A"
      );
    }

    animationFrameId = requestAnimationFrame(processFrame);
  }
</script>

<div class="absolute w-screen h-screen {good ? 'bg-green-700' : 'bg-zinc-800'}">
  <div class="flex flex-row justify-center">
    <div class="w-[50%] flex flex-col justify-center">
      <canvas bind:this={canvasEl} class="w-full"></canvas>
      <div class="w-full flex justify-center">
        {#if positions.length == 0}
          <p>Loading...</p>
        {/if}
        <div class="flex flex-col">
          <div>
            <!-- {anglel} -->

            {#if anglel > 50}
              left open
            {:else}
              left closed
            {/if}
          </div>
          <div>
            <!-- {angler} -->
            {#if angler > 50}
              right open
            {:else}
              right closed
            {/if}
          </div>
        </div>
      </div>
      <div
        class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4"
      >
        <!-- {#each positions as position, index}
          {#if index == 11 || index == 13 || index == 15}
            <div class="text-left text-wrap">
              {position.x}<br />
              {position.y}<br />
              {position.z}<br />
              <br />
            </div>
          {/if}
        {/each} -->
      </div>
    </div>
  </div>
</div>

<style>
  canvas {
    max-width: 100%;
    height: auto;
  }
</style>
