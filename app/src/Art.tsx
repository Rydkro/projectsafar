import React, { useId } from "react";
import { Image, ImageSourcePropType, View } from "react-native";
import Svg, { Defs, LinearGradient, Stop, Path, Rect } from "react-native-svg";
import { Kind } from "./data";
import bike from "../assets/bike.webp";
import auto from "../assets/auto.webp";
import cab from "../assets/cab.webp";
import box from "../assets/parcel.webp";
const pictures = { Bike: bike, Auto: auto, Cab: cab, Parcel: box };
export const ink = "#171B23",
  muted = "#596371",
  saffron = "#FF871F",
  /** Buttons and everything chosen, always solid with white on it */
  primary = "#CC4A00",
  orange = "#F7700F",
  green = "#08704E",
  border = "#DDE2E8",
  red = "#B82435",
  accent = "#A84300",
  /** Fill and edge of boxes and quiet buttons, dark enough to stand out on white */
  surface = "#E8ECF1",
  edge = "#C3CBD5";
export const mapColors = {
  land: "#E6EAEF",
  road: "#FFFFFF",
  edge: "#D0D7DF",
  park: "#BFE4CE",
  water: "#ABD8F3",
  label: "#566579",
  route: "#E85D04",
  pickup: "#008962",
  radius: "#E85D04",
  wash: "#FF7A0024",
};
// On the web, two drawings sharing a gradient ID break when the first one is hidden
const useGradient = () => useId().replace(/\W/g, "");
/** The letters of the logo */
export const logo = {
  R: "M198 430H360C430 430 479 481 479 547C479 600 448 645 401 661L486 780Q492 798 476 798H402Q394 798 389 791L312 671H270V784Q270 798 256 798H200Q187 798 187 784L186 444Q186 430 198 430ZM270 505V595H345C372 595 391 576 391 549C391 523 372 505 345 505Z",
  y: "M506 519H565Q575 519 579 529L637 678L695 530Q699 519 709 519H772Q788 519 783 533L667 813C643 873 608 905 553 905C535 905 515 902 503 895Q492 888 492 874C492 860 494 845 497 833Q501 819 514 820C523 823 531 826 541 826C573 826 591 800 591 770L494 540Q489 519 506 519Z",
  d: "M996 416H1055Q1068 416 1068 430V784Q1068 798 1054 798H1000Q986 798 986 784V766C968 791 938 805 899 805C826 805 768 740 768 659C768 577 826 512 899 512C935 512 965 524 983 544V430Q983 416 996 416ZM917 587C878 587 848 618 848 659C848 698 876 727 911 727C952 727 982 696 982 654C982 614 956 587 917 587Z",
};
export function Mark({ size = 33 }: { size?: number }) {
  const id = useGradient();
  return (
    <Svg width={size} height={size} viewBox="114 147 1026 1026">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0.1" stopColor="#ffffff" />
          <Stop offset="0.45" stopColor="#ffb51b" />
          <Stop offset="1" stopColor={orange} />
        </LinearGradient>
      </Defs>
      <Rect x="114" y="147" width="1026" height="1026" rx="300" fill={ink} />
      <Path d={logo.R + logo.d} fill="#fff" fillRule="evenodd" />
      <Path d={logo.y} fill={`url(#${id})`} />
    </Svg>
  );
}
/** Bike, auto or cab in colour. A parcel rides along on its corner */
export function Vehicle({
  kind,
  w = 58,
  parcel = false,
}: {
  kind: Kind;
  w?: number;
  parcel?: boolean;
}) {
  return (
    <View style={{ width: w, height: w * 0.8 }}>
      <Picture of={kind} w={w} />
      {parcel && (
        <View style={{ position: "absolute", left: -w * 0.08, top: 0 }}>
          <Picture of="Parcel" w={w * 0.46} />
        </View>
      )}
    </View>
  );
}
export function Picture({ of, w }: { of: Kind | "Parcel"; w: number }) {
  return (
    <Image
      source={pictures[of] as ImageSourcePropType}
      // Android copies a map marker once, so the picture must not fade in
      fadeDuration={0}
      style={{ width: w, height: w * 0.8 }}
    />
  );
}
/** On the map with nothing behind it: the picture has its own shadow on the road */
export function VehicleMarker({
  kind,
  assigned = false,
}: {
  kind: Kind;
  assigned?: boolean;
}) {
  return (
    <View collapsable={false}>
      <Vehicle kind={kind} w={assigned ? 74 : 54} />
    </View>
  );
}
export function RoadArt() {
  return (
    <Svg width="155" height="112" viewBox="0 0 155 112">
      {Array.from({ length: 13 }, (_, i) => (
        <Path
          key={i}
          d={`M${i * 5} 134 C${30 + i * 6} 44 ${170 + i * 4} 125 ${112 + i * 6} -20`}
          stroke="#C74406"
          strokeOpacity={0.12 + i * 0.028}
          strokeWidth="1.3"
          fill="none"
        />
      ))}
    </Svg>
  );
}
