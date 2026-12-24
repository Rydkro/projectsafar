import file from "./request.wav?url";
export function ring() {
  const audio = new Audio(file);
  audio.loop = true;
  const start = () => audio.play().catch(() => {});
  start();
  const retry = () => {
    if (audio.paused) start();
  };
  window.addEventListener("pointerdown", retry);
  return () => {
    window.removeEventListener("pointerdown", retry);
    audio.pause();
    audio.currentTime = 0;
  };
}
