(() => {
  "use strict";

  async function readBase64Asset(paths) {
    const parts = await Promise.all(paths.map(async (path) => {
      const response = await fetch(path, { credentials: "same-origin" });
      if (!response.ok) throw new Error(`Could not load ${path} (${response.status}).`);
      return (await response.text()).trim();
    }));
    const encoded = parts.join("");
    const binary = atob(encoded);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const decompressed = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(decompressed).text();
  }

  async function initialize() {
    if (!("DecompressionStream" in window)) {
      throw new Error("This browser does not support the compressed AURA Laboratory assets.");
    }
    const [styles, script] = await Promise.all([
      readBase64Asset(["/assets/laboratory/laboratory-css.b64"]),
      readBase64Asset([
        "/assets/laboratory/laboratory-js-1.b64",
        "/assets/laboratory/laboratory-js-2.b64"
      ])
    ]);

    const styleElement = document.createElement("style");
    styleElement.dataset.auraLaboratory = "true";
    styleElement.textContent = styles;
    document.head.append(styleElement);

    const scriptElement = document.createElement("script");
    scriptElement.textContent = script;
    document.body.append(scriptElement);
  }

  initialize().catch((error) => {
    console.error("AURA Laboratory could not initialize.", error);
    const notice = document.getElementById("lab-audio-error");
    if (notice) {
      notice.hidden = false;
      notice.dataset.kind = "error";
      notice.textContent = document.documentElement.lang.startsWith("en")
        ? "The laboratory assets could not be loaded. Please update your browser and reload the page."
        : "Não foi possível carregar os recursos do laboratório. Atualize seu navegador e recarregue a página.";
    }
  });
})();