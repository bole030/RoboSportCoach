<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import { TextToSpeech} from "@capacitor-community/text-to-speech";
  import { SpeechRecognition} from "@capacitor-community/speech-recognition";
  import {
    FilesetResolver,
    PoseLandmarker,
    DrawingUtils,
    type Landmark,
  } from "@mediapipe/tasks-vision";
  import {CapacitorHttp} from "@capacitor/core";

  let canvasEl: HTMLCanvasElement;
  let videoEl: HTMLVideoElement;
  let poseLandmarker: PoseLandmarker | undefined;
  let animationFrameId: number;
  let videoReady: boolean = false;
  let drawUtils: DrawingUtils;



  // Svelte 5 state variables
  let good: boolean = $state(false);

  let start: boolean = false;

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

  // Initialize time for TTS
  let timeout: boolean = false;
  let timeout2: boolean = false;

  onMount(async () => {
    videoEl = document.createElement("video");
    videoEl.autoplay = true;
    videoEl.playsInline = true;
    videoEl.muted = true;
    document.body.appendChild(videoEl);
    videoEl.style.display = "none";

    SpeechRecognition.available();

   await SpeechRecognition.requestPermissions();

   SpeechRecognition.start({
              language: "en-US",
              maxResults: 5,
              partialResults: true,
          });

   SpeechRecognition.addListener('partialResults', (data:any) => {
              console.log("test")
              console.log(data.matches)});
    try {
      const vision = await FilesetResolver.forVisionTasks("/mediapipe-wasm");

      // Load both models in parallel for faster startup
      [poseLandmarker] = await Promise.all([
        PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: `/models/pose_landmarker_full.task`,
            delegate: "GPU",
          },
          runningMode: "VIDEO",
          numPoses: 1,
        })
      ]);

      const stream = await navigator.mediaDevices.getUserMedia({
       facingMode: "environment",
       video: true});
      videoEl.srcObject = stream;

      videoEl.onloadedmetadata = async () => {
        await videoEl.play();
        videoReady = true;
        canvasEl.width = videoEl.videoWidth;
        canvasEl.height = videoEl.videoHeight;
        const ctx = canvasEl.getContext("2d")!;
        drawUtils = new DrawingUtils(ctx);
        animationFrameId = requestAnimationFrame(processFrame);
      };
    } catch (error) {
      console.error("Initialization Error:", error);
      alert("Failed to initialize. Check console for details.");
    }
  });

  onDestroy(() => {
    if (animationFrameId) cancelAnimationFrame(animationFrameId);
    if (videoEl?.srcObject) {
      (videoEl.srcObject as MediaStream)
        .getTracks()
        .forEach((track) => track.stop());
    }
    poseLandmarker?.close();
    handLandmarker?.close();
  });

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
    cosineAngle = Math.max(-1, Math.min(1, cosineAngle));
    return Math.acos(cosineAngle) * (180 / Math.PI);
  }

  async function processFrame() {
    if (
      !poseLandmarker ||
      !videoReady ||
      !drawUtils ||
      videoEl.readyState < 2
    ) {
      requestAnimationFrame(processFrame);
      return;
    }


    const now = performance.now();
    const poseResult = await poseLandmarker.detectForVideo(videoEl, now);

    const ctx = canvasEl.getContext("2d")!;
    ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    ctx.drawImage(videoEl, 0, 0, canvasEl.width, canvasEl.height);

    if (poseResult.worldLandmarks && poseResult.worldLandmarks.length > 0) {
      const poseWorldLandmarks = poseResult.worldLandmarks[0];

      rShoulder = poseWorldLandmarks[11];
      lShoulder = poseWorldLandmarks[12];
      rElbow = poseWorldLandmarks[13];
      lElbow = poseWorldLandmarks[14];
      rWrist = poseWorldLandmarks[15];
      lWrist = poseWorldLandmarks[16];
      rHip = poseWorldLandmarks[23];
      lHip = poseWorldLandmarks[24];
      rKnee = poseWorldLandmarks[25];
      lKnee = poseWorldLandmarks[26];

      angle_elbow_r = Math.round(calculateAngle(rShoulder, rElbow, rWrist));
      angle_elbow_l = Math.round(calculateAngle(lShoulder, lElbow, lWrist));
      angle_armpit_r = Math.round(calculateAngle(rElbow, rShoulder, rHip));
      angle_armpit_l = Math.round(calculateAngle(lElbow, lShoulder, lHip));
      angle_planck_r = Math.round(calculateAngle(rShoulder, rHip, rKnee));
      angle_planck_l = Math.round(calculateAngle(lShoulder, lHip, lKnee));
      const height_dif_r = rHip.x-rElbow.x;
      const height_dif_l = lHip.x-lElbow.x;

      if (height_dif_r <= 0 || height_dif_l <= 0 || angle_planck_r > 190 || angle_planck_l > 190)
        {speakUp("Rücken zu niedrig");
         doGet("http://192.168.204.235:443/color?c=3");}
      else if (angle_planck_r < 160 || angle_planck_l < 160)
        {speakUp("Rücken zu hoch");
         doGet("http://192.168.204.235:443/color?c=3");}
      else if (angle_armpit_r > 90 || angle_armpit_l > 90)
        {speakUp("Arm zu weit vorne");
         doGet("http://192.168.204.235:443/color?c=3");}
      else if (angle_armpit_r < 40 || angle_armpit_l < 40)
        {speakUp("Arme zu weit hinten");
         doGet("http://192.168.204.235:443/color?c=3");}
      else {speakUp("Good plank");
            doGet("http://192.168.204.235:443/color?c=1");}
      // drawing pose
      const poseScreenLandmarks = poseResult.landmarks[0];
      drawUtils.drawConnectors(
        poseScreenLandmarks,
        PoseLandmarker.POSE_CONNECTIONS
      );
      drawUtils.drawLandmarks(poseScreenLandmarks, { radius: 5 });
    }

    requestAnimationFrame(processFrame);
  }

  async function speakUp(text: string){
    if (!timeout){
        timeout = true;
        TextToSpeech.speak({text, lang:"de-DE"}).catch(console.error);
        setTimeout(() => (timeout = false), 4000);
    }
  }
  const doGet = (Url: string) => {
    const options = {
      url: Url,
      headers: {},
      params: {},
    };
    if (!timeout2){
        timeout = true;
        const response: HttpResponse = CapacitorHttp.get(options);
        setTimeout(() => (timeout2 = false), 4000);
    }

    // or...
    // const response = await CapacitorHttp.request({ ...options, method: 'GET' })
  };
</script>

<div class="absolute w-screen h-screen {good ? 'bg-green-700' : 'bg-zinc-800'}">
  <div class="w-full h-full flex flex-row">
    <canvas bind:this={canvasEl} class="w-[80%] h-max"></canvas>
    <div class="w-[20%] flex justify-center">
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

<style>
  canvas {
    max-width: 100%;
    height: auto;
    transform: scaleX(-1);
  }
</style>
