<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  // IMPORTANT: Importing from the deprecated package as requested
  import { SpeechRecognition } from '@capacitor-community/speech-recognition';

  let isListening = false;
  let transcribedText = '';
  let isAvailable = false;
  let statusMessage = 'Initializing...';

  // Array to hold the listener handles for cleanup
  let listenerHandles: any[] = [];

  onMount(async () => {
    // 1. Check for availability and permissions when the component is created
    try {
      isAvailable = (await SpeechRecognition.available()).available;
      if (isAvailable) {
        statusMessage = 'Plugin is available. Checking permissions...';
        const permission = await SpeechRecognition.checkPermissions();
        if (!permission) {
          await SpeechRecognition.checkPermissions();
        }
        statusMessage = 'Ready to listen';
      } else {
        statusMessage = 'Speech recognition not available on this device.';
      }
    } catch (e) {
      statusMessage = 'Could not initialize plugin.';
      console.error(e);
    }

    // 2. Add listeners for recognition events
    const partialResultHandle = SpeechRecognition.addListener('partialResults', (data) => {
      if (data && data.matches && data.matches.length > 0) {
        transcribedText = data.matches.join(' ');
      }
    });

    // Add the handle to our array for later cleanup
    listenerHandles.push(partialResultHandle);
  });

  // 3. Clean up listeners when the component is destroyed
  onDestroy(() => {
    listenerHandles.forEach(handle => handle.remove());
  });

  // Function to start the recognition process
  async function startRecognition() {
    if (!isAvailable || isListening) return;

    transcribedText = '';
    isListening = true;
    statusMessage = 'Listening...';

    try {
      await SpeechRecognition.start({
        language: 'en-US',
        partialResults: true,
      });
    } catch(e) {
      statusMessage = "Error starting recognition.";
      console.error(e);
      isListening = false;
    }
  }

  // Function to stop the recognition process
  async function stopRecognition() {
    if (!isListening) return;

    try {
      await SpeechRecognition.stop();
    } finally {
      isListening = false;
      statusMessage = 'Stopped listening';
    }
  }
</script>

<main>
  <h1>Deprecated Speech Recognizer (Svelte)</h1>
  <p class="status">{statusMessage}</p>

  {#if isAvailable}
    <div class="controls">
      {#if isListening}
        <button class="stop-button" on:click={stopRecognition}>
          Stop Listening
        </button>
      {:else}
        <button class="start-button" on:click={startRecognition}>
          Start Listening
        </button>
      {/if}
    </div>

    {#if transcribedText}
      <div class="result-box">
        <p>{transcribedText}</p>
      </div>
    {/if}

  {:else}
    <p class="error">This feature is not available on your device.</p>
  {/if}
</main>

<style>
  main {
    font-family: Arial, sans-serif;
    text-align: center;
    padding: 2rem;
  }
  .status {
    color: #666;
    font-style: italic;
    min-height: 1.2em;
  }
  .controls {
    margin-bottom: 1.5rem;
  }
  button {
    padding: 0.8rem 1.5rem;
    font-size: 1rem;
    border: none;
    border-radius: 8px;
    color: white;
    cursor: pointer;
    transition: background-color 0.3s;
  }
  .start-button {
    background-color: #4CAF50; /* Green */
  }
  .stop-button {
    background-color: #f44336; /* Red */
  }
  .result-box {
    margin-top: 2rem;
    padding: 1rem;
    border: 1px solid #ddd;
    border-radius: 8px;
    background-color: #f9f9f9;
    min-height: 50px;
    text-align: left;
  }
  .error {
    color: #f44336;
  }
</style>
