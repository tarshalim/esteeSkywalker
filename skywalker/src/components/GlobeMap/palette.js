// Marker, arc and country colours per theme. Photo spots use a phone photo
// map's dark dots; places, stories and trip stops keep the app's blue, red
// and rose.

export const MARKER_PALETTES = {
  light: {
    // Light: a hint of blue, not a fill (the photo heatmap is the star).
    visitedColor: "rgba(59, 130, 246, 0.12)",
    selectedColor: "rgba(250, 204, 21, 0.5)",
    gridColor: "rgba(255, 255, 255, 0.75)",
    // Photo spots: the dark grey dots of a phone photo map.
    photoDot: "#3c4043",
    labelText: "#1f2937",
    pinSelected: "#f59e0b",
    customPin: "#2563eb",
    customPinSelected: "#eab308",
    blogPin: "#e11d48",
    arcFrom: "rgba(225, 29, 72, 0.9)",
    arcTo: "rgba(245, 158, 11, 0.9)",
    arcDim: "rgba(225, 29, 72, 0.25)",
    stopPin: "#be123c",
    labelHalo: "rgba(255, 255, 255, 0.92)",
  },
  dark: {
    visitedColor: "rgba(96, 165, 250, 0.18)",
    selectedColor: "rgba(250, 204, 21, 0.6)",
    gridColor: "rgba(186, 230, 253, 0.4)",
    photoDot: "#cbd5e1",
    labelText: "#e2e8f0",
    pinSelected: "#fde047",
    customPin: "#7dd3fc",
    customPinSelected: "#fef9c3",
    blogPin: "#fb7185",
    arcFrom: "rgba(251, 113, 133, 0.95)",
    arcTo: "rgba(253, 224, 71, 0.95)",
    arcDim: "rgba(251, 113, 133, 0.3)",
    stopPin: "#fda4af",
    labelHalo: "rgba(15, 23, 42, 0.92)",
  },
};

export const paletteFor = (theme) => MARKER_PALETTES[theme] ?? MARKER_PALETTES.light;
