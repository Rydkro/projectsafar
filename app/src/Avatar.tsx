import React from "react";
import { Image } from "react-native";
import rider from "./fixtures/Aman.png";
import customer from "./fixtures/Yash.png";
import cab from "./fixtures/Meera.png";
import auto from "./fixtures/Karan.png";
import ravi from "./fixtures/Ravi.png";
const pics: Record<string, string | number> = {
  rider,
  customer,
  cab,
  auto,
  new: ravi,
  second: ravi,
};
export default function Avatar({
  id,
  size = 38,
}: {
  id: string;
  size?: number;
}) {
  const img = pics[id] || customer;
  return (
    <Image
      source={typeof img === "string" ? { uri: img } : img}
      style={{ width: size, height: size, borderRadius: size / 2 }}
    />
  );
}
