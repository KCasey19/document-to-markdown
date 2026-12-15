export function initializeConverter(convertDocument, convertMarkdownToPdf) {
  const input = document.querySelector("#file");
  const drop = document.querySelector("#browse-files");
  const fileLabel = document.querySelector("#file-label");
  const status = document.querySelector("#status");
  const result = document.querySelector("#result");
  const outputName = document.querySelector("#output-name");
  let resultUrl;
  // Browser download preferences are private. Only use them on an explicit URL.
  const browserDownload = new URLSearchParams(location.search).get("save") === "browser";
  if (browserDownload) {
    document.querySelector("#save-help").textContent =
      "Your browser handles saving after conversion. Turn on “Ask where to save each file” in Downloads settings to choose a folder.";
  }
  const themeButton = document.querySelector("#theme");
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const formats = new Set(input.accept.split(","));
  const maxBytes = 25 * 1024 * 1024;
  const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  if (isAppleMobile) {
    // JPEG and PNG enable iOS's photo actions. The generic data type keeps
    // documents and videos available in Files without adding a video camera action.
    input.accept = "image/jpeg,image/png,application/octet-stream";
  }

  function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    themeButton.textContent = theme === "dark" ? "Light mode" : "Dark mode";
    themeColor.content = theme === "dark" ? "#151b18" : "#f7f6f0";
  }

  try {
    if (localStorage.getItem("theme") === "light") setTheme("light");
  } catch {
    // The toggle still works when storage is blocked.
  }

  themeButton.addEventListener("click", () => {
    const theme = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    setTheme(theme);
    try {
      localStorage.setItem("theme", theme);
    } catch {
      // Keep the theme for the current page.
    }
  });

  function showStatus(message, error = false) {
    status.hidden = !message;
    status.textContent = message;
    status.classList.toggle("error", error);
  }

  async function chooseDestination(filename, output) {
    if (typeof window.showSaveFilePicker !== "function") return;
    try {
      return await window.showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: output.label + " file", accept: { [output.mime]: [output.extension] } }],
      });
    } catch (error) {
      if (error.name === "AbortError") throw error;
      // Some implementations reject file filters. Retry without filters only
      // for invalid options, never for a permission denial or cancellation.
      if (error.name === "TypeError") {
        try {
          return await window.showSaveFilePicker({ suggestedName: filename });
        } catch (retryError) {
          if (retryError.name === "AbortError") throw retryError;
        }
      }
    }
  }

  function releaseLink() {
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    resultUrl = undefined;
    outputName.replaceChildren();
  }

  function createResultLink(filename, blob) {
    releaseLink();
    const link = document.createElement("a");
    resultUrl = URL.createObjectURL(blob);
    link.href = resultUrl;
    link.download = filename;
    link.textContent = filename;
    outputName.replaceChildren(link);
    return link;
  }

  function requestDownload(filename, blob) {
    createResultLink(filename, blob).click();
    showStatus("Download requested. Click the filename to try again.");
  }

  async function saveResult(destination, filename, output, blob) {
    let reason = "Save As didn’t open automatically.";
    if (destination) {
      try {
        const writable = await destination.createWritable();
        await writable.write(blob);
        await writable.close();
        releaseLink();
        outputName.textContent = destination.name;
        showStatus(output.label + " saved.");
        return;
      } catch {
        reason = "The file couldn’t be written to that location.";
      }
    }

    // Keep the bytes available for the browser's own Save Link As command.
    // A normal click gives Chrome a fresh user gesture without re-converting.
    const link = createResultLink(filename, blob);
    const manual = "Right-click (Control-click on Mac) the filename and choose “Save Link As…” to pick a folder.";
    const canRetry = typeof window.showSaveFilePicker === "function";
    showStatus(canRetry ? reason + " Click the filename to retry. " + manual : manual);
    link.addEventListener("click", async event => {
      event.preventDefault();
      if (drop.disabled || !canRetry) return;
      drop.disabled = true;
      try {
        const next = await chooseDestination(filename, output);
        if (next) {
          await saveResult(next, filename, output, blob);
        } else {
          showStatus(manual);
        }
      } catch {
        showStatus("Save canceled. Click the filename to try again.");
      } finally {
        drop.disabled = false;
      }
    });
  }

  async function convertFile(file) {
    if (drop.disabled) return;
    const dot = file.name.lastIndexOf(".");
    const extension = dot > 0 ? file.name.slice(dot).toLowerCase() : "";
    if (!formats.has(extension)) {
      const message = [".heic", ".heif"].includes(extension)
        ? "Choose a JPEG or PNG photo."
        : "Choose a supported file type.";
      return showStatus(message, true);
    }
    if (file.size > maxBytes) return showStatus("Choose a file that is 25 MB or smaller.", true);
    if (file.size === 0) return showStatus("This file is empty. Choose another file.", true);

    releaseLink();
    document.querySelector("#preview").textContent = "";
    result.hidden = true;
    drop.disabled = true;
    fileLabel.textContent = file.name;
    showStatus("");
    try {
      const toPdf = convertMarkdownToPdf && [".md", ".markdown"].includes(extension);
      const output = toPdf
        ? { label: "PDF", extension: ".pdf", mime: "application/pdf" }
        : { label: "Markdown", extension: ".md", mime: "text/markdown" };
      const filename = file.name.slice(0, dot) + output.extension;
      // Request the native picker during the drop/change gesture, before any file reads.
      const destination = browserDownload ? null : await chooseDestination(filename, output);
      showStatus("Converting your document…");
      const converted = await convertDocument(file, extension, showStatus);
      const blob = toPdf
        ? await convertMarkdownToPdf(converted.markdown, showStatus)
        : new Blob([converted.markdown], { type: "text/markdown;charset=utf-8" });
      result.setAttribute("aria-label", "Converted " + output.label);
      result.querySelector("h2").textContent = output.label + " ready";
      result.querySelector("summary").textContent = toPdf ? "Preview Markdown source" : "Preview Markdown";
      document.querySelector("#preview").textContent = converted.markdown;
      result.hidden = false;
      if (browserDownload) requestDownload(filename, blob);
      else await saveResult(destination, filename, output, blob);
    } catch (error) {
      if (error.name === "AbortError") {
        showStatus("Save canceled. Choose a file to try again.");
      } else {
        if (!error.userMessage) console.error("Conversion failed:", error);
        showStatus(error.userMessage || "The converter could not complete the request. Try again.", true);
      }
    } finally {
      drop.disabled = false;
      fileLabel.textContent = "Drop a file here";
    }
  }

  drop.addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    const file = input.files[0];
    input.value = "";
    if (file) convertFile(file);
  });

  drop.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (!drop.disabled) drop.classList.add("dragging");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("dragging"));
  drop.addEventListener("drop", (event) => {
    event.preventDefault();
    drop.classList.remove("dragging");
    if (drop.disabled || !event.dataTransfer.files.length) return;
    if (event.dataTransfer.files.length > 1) {
      showStatus("Drop one file at a time.", true);
      return;
    }
    convertFile(event.dataTransfer.files[0]);
  });
}
