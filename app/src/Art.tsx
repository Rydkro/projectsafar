import React, { useId } from "react";
import Svg, {
  Defs,
  LinearGradient,
  Stop,
  Path,
  Circle,
  Ellipse,
  Rect,
  G,
  G as Group,
} from "react-native-svg";
import { Kind } from "./data";
export const ink = "#000000",
  muted = "#4d4d4d",
  /** Buttons and filled cards. Everything on it is white, black is hard to read there */
  saffron = "#f05a00",
  /** Only for drawings */
  amber = "#ff9500",
  orange = "#ff6b00",
  green = "#18734d",
  border = "#c4c4c4",
  red = "#c62828";
// On the web, two drawings sharing a gradient ID break when the first one is hidden
const useGradient = () => useId().replace(/\W/g, "");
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
      <Path
        d="M198 430H360C430 430 479 481 479 547C479 600 448 645 401 661L486 780Q492 798 476 798H402Q394 798 389 791L312 671H270V784Q270 798 256 798H200Q187 798 187 784L186 444Q186 430 198 430ZM270 505V595H345C372 595 391 576 391 549C391 523 372 505 345 505ZM996 416H1055Q1068 416 1068 430V784Q1068 798 1054 798H1000Q986 798 986 784V766C968 791 938 805 899 805C826 805 768 740 768 659C768 577 826 512 899 512C935 512 965 524 983 544V430Q983 416 996 416ZM917 587C878 587 848 618 848 659C848 698 876 727 911 727C952 727 982 696 982 654C982 614 956 587 917 587Z"
        fill="#fff"
        fillRule="evenodd"
      />
      <Path
        d="M506 519H565Q575 519 579 529L637 678L695 530Q699 519 709 519H772Q788 519 783 533L667 813C643 873 608 905 553 905C535 905 515 902 503 895Q492 888 492 874C492 860 494 845 497 833Q501 819 514 820C523 823 531 826 541 826C573 826 591 800 591 770L494 540Q489 519 506 519Z"
        fill={`url(#${id})`}
      />
    </Svg>
  );
}
export function Vehicle({
  kind,
  w = 74,
  paint = amber,
}: {
  kind: Kind;
  w?: number;
  paint?: string;
}) {
  const wheel = (x: number, y: number, r: number) => (
    <G>
      <Circle cx={x} cy={y} r={r} fill="#1a2425" />
      <Circle cx={x} cy={y} r={r * 0.62} fill="#92a19f" />
      <Circle cx={x} cy={y} r={r * 0.45} fill="#354444" />
      <Circle cx={x} cy={y} r={r * 0.18} fill="#fdfefe" />
    </G>
  );
  return (
    <Svg width={w} height={w * 0.59} viewBox="0 0 120 71">
      <Ellipse cx="61" cy="61" rx="53" ry="5" fill="#112823" opacity=".10" />
      {kind === "Bike" ? (
        <Group>
          {wheel(25, 48, 16)}
          {wheel(95, 48, 16)}
          <Path
            d="M24 48L52 44L66 32M95 48L79 11H70"
            stroke="#253432"
            strokeWidth="5"
            strokeLinecap="round"
            fill="none"
          />
          <Path d="M95 47L84 23" stroke="#b4bbbf" strokeWidth="3" />
          <Path
            d="M10 22L30 25L49 28Q57 13 77 19L81 26L65 48L47 51L37 38H28Z"
            fill="#203332"
          />
          <Path
            d="M48 25Q56 14 72 17L80 24L68 34L48 30L30 36L16 26Z"
            fill={paint}
          />
          <Path d="M53 23Q62 16 73 21L67 24Z" fill="#ffe6ae" />
          <Path d="M9 20L34 21L48 25L54 31L27 29Z" fill="#151d20" />
          <Path d="M13 24L26 25L21 29L14 28Z" fill="#ed6444" />
          <Path d="M79 14L90 17L94 26L82 26Z" fill="#1a2422" />
          <Path d="M84 18L91 20L92 24L86 23Z" fill="#ffdd77" />
          <Path
            d="M78 38Q89 23 106 33L94 34L82 41Z"
            fill={paint === amber ? orange : paint}
          />
          <Path
            d="M28 44L44 29M70 18L65 9H60M62 50L75 34"
            stroke="#596e67"
            strokeWidth="3"
            fill="none"
          />
          <Circle cx="54" cy="43" r="10" fill="#303d42" />
          <Circle cx="54" cy="43" r="7" fill="#7e9090" />
          <Circle cx="54" cy="43" r="4" fill="#3c4a4d" />
          <Path d="M15 48L53 54L47 58L15 54Z" fill="#566768" />
          <Path d="M15 49L45 54" stroke="#d6dddc" strokeWidth="2" />
        </Group>
      ) : kind === "Auto" ? (
        <G>
          <Path
            d="M10 47L11 20Q12 7 29 6H69Q78 6 83 14L97 40L92 54H14Z"
            fill="#243431"
          />
          <Path d="M11 26H77L90 38L86 55H13Z" fill="#0a8b59" />
          <Path
            d="M11 21L14 14Q16 9 29 9H70Q76 9 80 15L94 38L102 43L101 49H78V32H10Z"
            fill="#ffc03a"
          />
          <Path d="M19 15H37V30H17ZM43 15H68V46H43Z" fill="#213332" />
          <Path d="M47 17H66V37H58V31H48Z" fill="#d3e6dd" />
          <Path d="M74 15H79L91 35H76Z" fill="#485b5b" />
          <Path d="M78 18L86 32H82Z" fill="#abbcb9" />
          <Path d="M11 40H37M14 43H34" stroke="#83d4a1" strokeWidth="2" />
          {wheel(29, 53, 11)}
          {wheel(92, 53, 11)}
          <Path d="M79 51Q89 33 105 48L93 46Z" fill="#f9ab16" />
          <Rect x="94" y="39" width="6" height="5" rx="2" fill="white" />
          <Rect x="10" y="35" width="4" height="8" fill="#f35234" />
        </G>
      ) : (
        <G>
          <Path
            d="M5 47L9 31L25 27L40 15Q46 11 65 13L74 15L93 30L109 35Q116 39 115 52L7 53Z"
            fill="#c0c9cc"
            stroke="#788783"
            strokeWidth="1.4"
          />
          <Path d="M9 32L34 27H84L107 36L112 42L7 43Z" fill="#fafbf7" />
          <Path
            d="M28 29L42 17Q45 15 55 15V28ZM59 15L70 17L86 29H59Z"
            fill="#2d3d40"
          />
          <Path
            d="M42 19L33 27H41L50 17ZM63 17L76 27H81L69 18Z"
            fill="#5f7875"
          />
          <Path d="M9 36H16L19 41H9Z" fill="#f36943" />
          <Path d="M97 35L110 38L112 42H104Z" fill="#ffcd49" />
          <Path
            d="M36 49H77M42 33H49M64 33H71"
            stroke="#758685"
            strokeWidth="2"
          />
          <Path d="M75 29L83 26L86 31H77Z" fill="#1e2b29" />
          {wheel(26, 52, 11)}
          {wheel(91, 52, 11)}
        </G>
      )}
    </Svg>
  );
}
export function RoadArt() {
  return (
    <Svg width="155" height="112" viewBox="0 0 155 112">
      {Array.from({ length: 13 }, (_, i) => (
        <Path
          key={i}
          d={`M${i * 5} 134 C${30 + i * 6} 44 ${170 + i * 4} 125 ${112 + i * 6} -20`}
          stroke="white"
          strokeOpacity={0.12 + i * 0.028}
          strokeWidth="1.3"
          fill="none"
        />
      ))}
    </Svg>
  );
}
