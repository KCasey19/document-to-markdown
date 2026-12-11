import { initializeConverter } from "./converter-ui.js";

initializeConverter(async (file) => {
  const formData = new FormData();
  formData.append("file", file);
  const response = await fetch("/convert", { method: "POST", body: formData });
  const body = await response.json();
  if (!response.ok) {
    const error = new Error("Conversion request failed.");
    error.userMessage = body.error;
    throw error;
  }
  return body;
});
