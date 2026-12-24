import { createAudioPlayer } from "expo-audio";
import { Vibration } from "react-native";
export function ring() {
  const player = createAudioPlayer(require("./request.wav"));
  player.loop = true;
  player.play();
  Vibration.vibrate([0, 300, 300, 300, 1500], true);
  return () => {
    Vibration.cancel();
    player.pause();
    player.remove();
  };
}
