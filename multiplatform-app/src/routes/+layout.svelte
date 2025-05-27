<script>
  import "../app.css";

  let { children } = $props();
</script>

<div class="app-container">
  <main>
    {@render children()}
  </main>
</div>
