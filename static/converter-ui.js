export function initializeConverter(convertDocument, convertMarkdownToPdf) {
  const input = document.querySelector("#file");
  const drop = document.querySelector("#browse-files");
  const fileLabel = document.querySelector("#file-label");
  const status = document.querySelector("#status");
  const result = document.querySelector("#result");
  const browserSave = document.querySelector("#browser-save");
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
    browserSave.checked = localStorage.getItem("browserSave") === "true";
    if (localStorage.getItem("theme") === "light") setTheme("light");
  } catch {
    // The toggle still works when storage is blocked.
  }

  browserSave.addEventListener("change", () => {
    try {
      localStorage.setItem("browserSave", String(browserSave.checked));
    } catch {
      // The setting still works for this tab.
    }
  });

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

  // Only the browser can apply the user's “Ask where to save” preference.
  function saveUsingBrowser(blob, filename) {
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = filename;
    document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }
  }

  function supportsSavePicker() {
    return window.self === window.top && typeof window.showSaveFilePicker === "function";
  }

  async function chooseDestination(filename, output) {
    if (!supportsSavePicker()) return undefined;
    try {
      return await window.showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: output.label + " file", accept: { [output.mime]: [output.extension] } }],
      });
    } catch (error) {
      if (error.name === "AbortError") throw error;
      // File selection and drop events may lack the activation the picker requires.
      return undefined;
    }
  }

  // Some browsers require a fresh user gesture after a drop. Keep the converted
  // file available in a modal, so the user can choose a location without re-uploading.
  async function promptForDestination(blob, filename, output) {
    const dialog = document.createElement("dialog");
    dialog.className = "save-location";
    dialog.setAttribute("aria-labelledby", "save-title");
    dialog.innerHTML = `
      <h2 id="save-title">Where would you like to save this file?</h2>
      <p id="save-instructions" role="status"></p>
      <a aria-describedby="save-instructions"></a>
      <form method="dialog"><button>Close</button></form>`;
    const link = dialog.querySelector("a");
    const instructions = dialog.querySelector("p");
    const file = new File([blob], filename, { type: output.mime });
    const share = { files: [file] };
    const manual = "Right-click or press and hold the filename, then choose “Save link as…” to select a folder.";
    let retryPicker = supportsSavePicker();
    let canShare = typeof navigator.share === "function" && navigator.canShare?.(share);
    let destination;
    let busy = false;

    function updateInstructions() {
      if (retryPicker) instructions.textContent = "Select the filename to open the save dialog.";
      else if (canShare) instructions.textContent = "Select the filename, then choose Save to Files or a storage app.";
      else instructions.textContent = manual;
    }

    link.textContent = filename;
    link.download = filename;
    link.href = URL.createObjectURL(file);
    link.onclick = async event => {
      event.preventDefault();
      if (busy) return;
      busy = true;
      try {
        if (retryPicker) {
          destination = await chooseDestination(filename, output);
          if (destination) dialog.close();
          else retryPicker = false;
        } else if (canShare) {
          await navigator.share(share);
          dialog.close();
        }
        updateInstructions();
      } catch (error) {
        if (error.name === "AbortError") {
          showStatus("Save canceled. Choose a file to try again.");
          dialog.close();
        } else {
          canShare = false;
          instructions.textContent = manual;
        }
      } finally {
        busy = false;
      }
    };
    updateInstructions();
    document.body.append(dialog);
    try {
      const closed = new Promise(resolve => dialog.addEventListener("close", resolve, { once: true }));
      dialog.showModal();
      await closed;
      return destination;
    } finally {
      URL.revokeObjectURL(link.href);
      dialog.remove();
    }
  }

  async function convertFile(file) {
    if (drop.disabled) return;
    result.hidden = true;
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

    const useBrowser = browserSave.checked;
    browserSave.disabled = true;
    drop.disabled = true;
    fileLabel.textContent = file.name;
    showStatus("");
    try {
      const toPdf = convertMarkdownToPdf && [".md", ".markdown"].includes(extension);
      const output = toPdf
        ? { label: "PDF", extension: ".pdf", mime: "application/pdf" }
        : { label: "Markdown", extension: ".md", mime: "text/markdown" };
      const filename = file.name.slice(0, dot) + output.extension;
      let destination = useBrowser ? undefined : await chooseDestination(filename, output);
      showStatus("Converting your document…");
      const converted = await convertDocument(file, extension, showStatus);
      const blob = toPdf
        ? await convertMarkdownToPdf(converted.markdown, showStatus)
        : new Blob([converted.markdown], { type: "text/markdown;charset=utf-8" });
      result.setAttribute("aria-label", "Converted " + output.label);
      result.querySelector("h2").textContent = output.label + " ready";
      result.querySelector("summary").textContent = toPdf ? "Preview Markdown source" : "Preview Markdown";
      document.querySelector("#output-name").textContent = destination?.name ?? filename;
      document.querySelector("#preview").textContent = converted.markdown;
      result.hidden = false;

      if (useBrowser) {
        saveUsingBrowser(blob, filename);
        showStatus(output.label + " sent to your browser for saving.");
        return;
      }

      if (!destination) {
        showStatus(output.label + " ready.");
        destination = await promptForDestination(blob, filename, output);
        if (!destination) return;
        document.querySelector("#output-name").textContent = destination.name;
      }

      const writable = await destination.createWritable();
      await writable.write(blob);
      await writable.close();
      showStatus(output.label + " saved.");
    } catch (error) {
      if (error.name === "AbortError" && result.hidden) {
        showStatus("Save canceled. Choose a file to try again.");
      } else if (!result.hidden) {
        showStatus("Could not save the file. Choose it again to retry.", true);
      } else {
        if (!error.userMessage) console.error("Conversion failed:", error);
        showStatus(error.userMessage || "The converter could not complete the request. Try again.", true);
      }
    } finally {
      browserSave.disabled = false;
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
