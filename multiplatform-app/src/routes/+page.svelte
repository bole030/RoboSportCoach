<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import {
    FilesetResolver,
    PoseLandmarker,
    DrawingUtils
  } from '@mediapipe/tasks-vision';

  let canvasEl: HTMLCanvasElement;
  let videoEl: HTMLVideoElement;
  let poseLandmarker: PoseLandmarker | undefined;
  let animationFrameId: number;
  let videoReady: boolean = false; // New state to track if video is truly ready

  onMount(async () => {
    videoEl = document.createElement('video');
    videoEl.autoplay = true;
    videoEl.playsInline = true;
    videoEl.muted = true; // Mute the video to help with autoplay policies
    document.body.appendChild(videoEl);
    videoEl.style.display = 'none'; // Hide if you only want canvas output

    try {
      console.log('Loading MediaPipe vision tasks...');
      const vision = await FilesetResolver.forVisionTasks(
        "/mediapipe-wasm"
      );
      console.log('Creating PoseLandmarker...');
      poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath:
            '/models/pose_landmarker_full.task',
            delegate: "GPU"
        },
        runningMode: 'VIDEO'
      });
      console.log('PoseLandmarker loaded.');

      try {
        console.log('Requesting camera access...');
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        videoEl.srcObject = stream;

        await new Promise<void>((resolve) => {
          videoEl.onloadedmetadata = () => {
            console.log('Video metadata loaded.');
            // Wait for enough data to be available for continuous playback
            // videoEl.readyState === 4 means HAVE_ENOUGH_DATA
            // videoEl.oncanplaythrough can also be used, but readyState >= 2 is generally sufficient for initial frame
            resolve();
          };
        });

        // Ensure the video is actually playing before proceeding
        await videoEl.play(); // Explicitly try to play the video
        videoReady = true; // Set flag that video is ready

      } catch (err) {
        console.error('Camera access or video playback error:', err);
        alert('Could not access camera or play video. Please ensure camera permissions are granted and try again.');
        return;
      }

      // Set canvas to match video size
      canvasEl.width = videoEl.videoWidth;
      canvasEl.height = videoEl.videoHeight;
      console.log(`Canvas size set to: ${canvasEl.width}x${canvasEl.height}`);

      // Start frame loop only if video is ready
      if (videoReady) {
         console.log('Starting video processing loop...');
         animationFrameId = requestAnimationFrame(processFrame);
      }

    } catch (error) {
      console.error('Error during MediaPipe initialization or model loading:', error);
      alert('Failed to load necessary components. Check console for details.');
    }
  });

  onDestroy(() => {
    console.log('Cleaning up resources...');
    if (animationFrameId) {
      cancelAnimationFrame(animationFrameId);
    }
    if (videoEl) {
      videoEl.pause(); // Pause video before stopping tracks
      if (videoEl.srcObject) {
        (videoEl.srcObject as MediaStream).getTracks().forEach(track => track.stop());
        videoEl.srcObject = null;
      }
      if (videoEl.parentNode) {
        videoEl.parentNode.removeChild(videoEl);
      }
    }
    if (poseLandmarker) {
      poseLandmarker.close();
    }
    console.log('Cleanup complete.');
  });

  async function processFrame() {
    // Only proceed if everything is loaded and the video is truly ready and playing
    if (poseLandmarker && videoReady && videoEl.readyState >= 2) {
      // It's crucial that videoEl.currentTime is updated by the browser for continuous detection
      // MediaPipe suggests using performance.now() for the timestamp in VIDEO mode
      const now = performance.now();
      const result = await poseLandmarker.detectForVideo(videoEl, now);

      // Draw video frame
      const ctx = canvasEl.getContext('2d')!;
      ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
      ctx.drawImage(videoEl, 0, 0, canvasEl.width, canvasEl.height);

      // Draw landmarks
      const draw = new DrawingUtils(ctx);
      if (result.landmarks) {
        for (const landmarks of result.landmarks) {
          draw.drawConnectors(landmarks, PoseLandmarker.POSE_CONNECTIONS);
          draw.drawLandmarks(landmarks, {
            radius: (data) => DrawingUtils.lerp(data.from!.z, -0.15, 0.1, 5, 1)
          });
        }
      }
    } else {
        // Log if conditions aren't met, to help debug why it's not processing
        console.log("Waiting for video/landmarker to be ready. Current state: ",
                     "landmarker:", !!poseLandmarker,
                     "videoReady:", videoReady,
                     "readyState:", videoEl ? videoEl.readyState : 'N/A');
    }

    // ALWAYS request the next frame, regardless of whether processing happened in this frame.
    // This ensures the loop continues to check for readiness.
    animationFrameId = requestAnimationFrame(processFrame);
  }
</script>

<canvas
  bind:this={canvasEl}
  style="border:1px solid #ccc; display:block; margin:auto;"
></canvas>

<style>
  canvas {
    max-width: 100%;
    height: auto;
  }
</style>