// iOS Safari zooms the page when two taps land close together. Cancel the
// double-tap gesture's default action. Single taps and clicks still work,
// and pinch zoom is untouched.
document.addEventListener('dblclick', (event) => event.preventDefault())
