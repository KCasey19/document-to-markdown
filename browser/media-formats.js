export async function convertMedia(file) {
  const { parseBlob } = await import("music-metadata");
  const { common, format } = await parseBlob(file, { skipCovers: true });
  const fields = {
    Title: common.title,
    Artist: common.artist,
    Album: common.album,
    Genre: common.genre?.join(", "),
    Track: common.track?.no,
    NumChannels: format.numberOfChannels,
    SampleRate: format.sampleRate,
    BitsPerSample: format.bitsPerSample,
    Duration: format.duration?.toFixed(2),
    Container: format.container,
    Codec: format.codec,
  };
  return Object.entries(fields).filter(([, value]) => value != null && value !== "")
    .map(([key, value]) => `${key}: ${value}`).join("\n");
}

export async function readPhotoMetadata(file, width, height) {
  const lines = [`ImageSize: ${width}x${height}`];
  try {
    const { parse } = await import("exifr");
    const values = await parse(file, { tiff: true, exif: true, gps: false, xmp: true, iptc: true });
    for (const field of ["Title", "ImageDescription", "Artist", "Make", "Model", "DateTimeOriginal"]) {
      const value = values?.[field];
      if (value != null && value !== "") {
        lines.push(`${field}: ${value instanceof Date ? value.toISOString() : value}`);
      }
    }
  } catch {
    // Images without usable metadata still have dimensions and can be read by OCR.
  }
  return lines.join("\n");
}
