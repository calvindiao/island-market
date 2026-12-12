import { SEAT_STYLES } from "../shared/model";

// Centred on (0, 0) in a 24-unit box. Text glyphs vary in size and baseline
// across platforms and can turn into colour emoji on mobile.
const marks = {
  "●": "M-10 0a10 10 0 1 0 20 0a10 10 0 1 0-20 0",
  "■": "M-9-9H9V9H-9Z",
  "▲": "M0-11 11 9H-11Z",
  "◆": "M0-12 12 0 0 12-12 0Z",
  "✚": "M-4-11H4V-4H11V4H4V11H-4V4H-11V-4H-4Z",
  "⬢": "M-11 0-5.5-9.5H5.5L11 0 5.5 9.5H-5.5Z",
  "★": "M0-12 3.5-4 12-3 5.6 2.4 7.5 11 0 6.5-7.5 11-5.6 2.4-12-3-3.5-4Z",
  "♥": "M0 11C-4 7-11 2-11-4A6 6 0 0 1 0-7 6 6 0 0 1 11-4C11 2 4 7 0 11Z",
};

export function SeatEmblem({ seat }: { seat: number }) {
  return <path fill="currentColor" d={marks[SEAT_STYLES[seat].symbol]} />;
}

export function HousePiece({ seat, city = false }: { seat: number; city?: boolean }) {
  const shape = city
    ? "M-25 19V-6H-28V-24H-17V-15H-6V-24H6V-15H17V-24H28V-6H25V19Z"
    : "M-21 19V-3H-25L0-26 25-3H21V19Z";
  return <g strokeLinejoin="round">
    <path d={shape} transform="translate(0 3)" stroke="#13283b" strokeWidth="9" fill="#13283b" opacity=".55" />
    <path d={shape} stroke="#152c41" strokeWidth="9" />
    <path d={shape} stroke="#fffff6" strokeWidth="5" fill={SEAT_STYLES[seat].color} />
    <path d={city ? "M-22 11H22V16H-22Z" : "M-18 11H18V16H-18Z"} fill="#001328" opacity=".21" />
    {!city && <path d="M-16-6 0-21 16-6 0-14Z" fill="white" opacity=".28" />}
    <g color="white" transform={city ? "scale(1.16)" : "translate(0 1) scale(.88)"}><SeatEmblem seat={seat} /></g>
  </g>;
}
