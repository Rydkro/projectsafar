import React from "react";
import { View } from "react-native";
import { ink } from "./Art";
import { T } from "./UI";
/** The first letter of the name */
export default function Avatar({
  name,
  size = 46,
}: {
  name?: string;
  size?: number;
}) {
  return (
    <View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: ink,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <T n={Math.round(size * 0.42)} b={800} c="white">
        {[...(name || "?").trim()][0].toUpperCase()}
      </T>
    </View>
  );
}
