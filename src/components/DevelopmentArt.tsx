import type { DevelopmentKind } from "../shared/model";

// Five miniature island scenes. Each has a distinct silhouette as well as a
// distinct sky colour so copies of the same card are easy to spot in a hand.
const scenes = {
  knight: <>
    <path fill="#74cacc" d="M0 0h80v100H0z" />
    <circle cx="27" cy="39" r="22" fill="#ffdf89" />
    <path fill="#ebfaf1" d="M62 34c0-5 6-6 8-4 1-5 8-5 10-2v7H62ZM0 46v-5c7-9 15-3 15 0 6-2 9 2 9 5Z" />
    <path fill="#257583" d="M0 57l17-9 26 12 18-17 19 9v48H0Z" />
    <path fill="#164357" d="M0 70q32-12 80-3v33H0Z" />
    <g stroke="#48292a" strokeWidth="2.6" strokeLinejoin="round">
      <path fill="#e7573a" d="M29 31C46 13 63 28 65 39l-4 1 9 10-6 1 6 13-8-2-4 10-20-29Z" />
      <path fill="#fff2cd" d="M30 34l-4-14 10 7 7-11 3 16q11 5 13 18l2 20H27c-1-11 13-13 14-25l-19 9-8-7 12-13Z" />
      <path fill="#b4c8be" stroke="none" d="m23 51 21-11c5 10-8 21-5 28H29c1-9 15-13 13-25Z" />
      <path fill="#628389" stroke="none" d="M49 38q8 6 9 16l2 14h-9l3-14Z" />
      <path fill="#ffb743" d="m25 37 5 13-4 2-5-10ZM24 69h38l3 9H20Z" />
      <path fill="#b0663d" d="M21 78h44l-4 6H22Z" />
      <path d="M49 28q10 2 13 9" fill="none" stroke="#ffaf52" />
    </g>
    <circle cx="33" cy="36" r="2.6" fill="#36232a" />
    <circle cx="19" cy="47" r="1.5" fill="#36232a" />
  </>,
  "victory-point": <>
    <path fill="#373769" d="M0 0h80v100H0z" />
    <path fill="#94537d" d="m0 55 80-27v72H0z" />
    <path fill="#e58a61" d="m0 62 80-14v52H0z" />
    <path fill="#fdd571" d="m0 68 80-8v40H0z" />
    <path fill="#3e5072" d="M0 72h80v28H0Z" />
    <path fill="#fff2b2" d="M37 42 0 38v14l37-5Zm7 0 36-4v14l-36-5Z" />
    <path fill="#172e48" d="M0 89 29 75l15-6 25 10 11 15v6H0Z" />
    <g stroke="#39283d" strokeWidth="2.4" strokeLinejoin="round">
      <path d="M19 30v-8m-4 4h8m38-1v-8m-4 4h8" stroke="#ffedb8" />
      <path fill="#fff2cf" d="M33 49h14l5 28H28Z" />
      <path fill="#df5230" stroke="none" d="m32 58 16-6 1 8-18 7Zm-2 15 19-7 2 10H30Z" />
      <path fill="#1a3950" stroke="none" opacity=".45" d="M42 49h5l5 28H42Z" />
      <path fill="#15394d" d="M37 77v-6a3 3 0 0 1 6 0v6Z" />
      <path fill="#ffffdf" d="M31 38h18v11H31Z" />
      <path fill="#d95331" d="M27 38 40 29l13 9Zm0 11h26v4H27Z" />
      <path stroke="#fff2b2" fill="#ffbf38" d="m40 11 2.7 6.8 7.3.6-5.7 4.8 1.8 7.1L40 26l-6.1 4.3 1.8-7.1-5.7-4.8 7.3-.6Z" />
    </g>
    <path stroke="#a6ced5" strokeWidth="2" d="M7 75h10m39 0h12m-48 9h13m12 3h9" />
  </>,
  "road-building": <>
    <path fill="#8bd1d5" d="M0 0h80v100H0z" />
    <circle fill="#fff2a6" cx="52" cy="29" r="16" />
    <path fill="#fff5d6" d="M0 26h40q0-7-9-5c-1-8-15-11-17-3C3 17 0 20 0 26Z" />
    <path fill="#58828b" d="M0 42 27 24l18 17 14-21 21 22v58H0Z" />
    <path fill="#f8f6da" d="m16 31 11-7 6 6-5-1-6 5 1-4Zm34 3 9-14 13 14-12-5 1 4-6-3Z" />
    <path fill="#a7cb62" d="M0 46q27-15 51-5 11-5 29-7v66H0Z" />
    <path fill="#529852" d="M0 44q37 3 64 17l16-5v44H0Z" />
    <path fill="#216859" d="M80 40q-17 14-46 21T0 75v25h80Z" />
    <path stroke="#9c5829" fill="#e49749" strokeWidth="2.4"
      d="M38 38q45 3 13 13T53 72q15 5 32 28H26q3-6-6-14C-9 52 77 49 38 38Z" />
    <path fill="#ffdb89" d="M38 38q44 3 14 12T40 69Q61 77 59 100H36Q-6 65 39 53t-1-15Z" />
    <g fill="#b96c34" stroke="#532e23" strokeWidth="2.6" strokeLinejoin="round">
      <path d="M16 37h5v29h-5Zm-5 3h17l6 5-6 5H11Z" />
      <path stroke="#ffe49c" d="M13 43h14" />
      <path fill="#f3ce7d" d="M54 65h6v18h-6zm-4 3-6 5 6 5h18V68Z" />
    </g>
    <path fill="#ffe7a3" d="M18 86h7l5 4H20Zm39-25 6-5h8l-7 5Z" />
  </>,
  "year-of-plenty": <>
    <path fill="#f99250" d="M0 0h80v100H0z" />
    <circle fill="#ffe79b" cx="40" cy="37" r="25" />
    <path fill="#f6c152" d="M0 45q39 3 80-13v68H0Z" />
    <path fill="#91ab43" d="M0 49c15-6 41-5 80 10v41H0Z" />
    <path fill="#40713d" d="M0 78q34-24 80-24v46H0Z" />
    <g strokeWidth="2.4" stroke="#583722" strokeLinejoin="round">
      <path fill="#efd642" d="M38 55 19 32l4-4 20 24Z" />
      <path fill="#ffe47b" d="M24 34q-13-1-10-15 11 2 10 15Zm8 6q-9-9-1-20 9 9 1 20Zm-5 3q-13 4-16-9 13-2 16 9Z" />
      <path fill="#6fa348" d="M45 41q0-15 18-18-1 13-18 18Zm-1-3q-12-7-7-18 11 6 7 18Z" />
      <circle fill="#e84e2c" cx="51" cy="47" r="13" />
      <circle fill="#abcc4e" cx="30" cy="54" r="14" />
      <path fill="#eea046" d="m13 54 7 24q20 4 40 0l7-24Z" />
      <path fill="#9c4d28" d="M11 52h58v7H11Z" />
      <path stroke="#9c5724" d="M25 60l4 18m11-18v19m15-19-4 18m-34-9h46" />
    </g>
    <path stroke="#fff0a3" strokeWidth="3" strokeLinecap="round" d="M45 44q1-4 6-5M23 49q2-4 6-4M16 55h30" fill="none" />
  </>,
  monopoly: <>
    <path fill="#3583ac" d="M0 0h80v100H0z" />
    <circle fill="#ffc866" cx="55" cy="37" r="18" />
    <path fill="#fff0c6" d="M0 35v-7c6-3 10-2 12 1 4-8 17-2 14 6Zm80 9H55q0-6 8-5c5-9 15-6 17 1Z" />
    <path fill="#1c637b" d="m0 49 12 6 14-4 28 4 26-8v53H0Z" />
    <path fill="#53bcc0" d="M0 59h80v41H0Z" />
    <path fill="#055470" d="M0 78q20-7 40 0t40 0v22H0Z" />
    <g stroke="#3b2731" strokeWidth="2.6" strokeLinejoin="round">
      <path d="M40 16v48" strokeWidth="4" />
      <path fill="#ed5139" d="M40 12 58 17 40 23Z" />
      <path fill="#fff1c7" d="M36 24Q17 35 16 52h20Zm8 5v23h20Z" />
      <path fill="#dd5e43" d="M35 31q-12 9-11 21h5q0-10 6-14Z" stroke="none" />
      <path fill="#b2673a" d="m9 58 17 4 42-4-9 15H24Z" />
      <path d="M19 64h41" stroke="#f5b853" strokeWidth="3" />
      <path fill="#ffcc47" d="M46 74h20v7H46Zm0-7h20v7H46Z" />
      <circle fill="#ffcf50" cx="41" cy="74" r="10" />
      <circle fill="#d38522" cx="41" cy="74" r="6" stroke="none" />
      <path d="m41 69 4 5-4 5-4-5Z" fill="#ffec85" stroke="none" />
    </g>
    <path d="M6 74h14m1 10h7m22 3h9" stroke="#a6efdc" strokeLinecap="round" strokeWidth="2.5" />
  </>,
} satisfies Record<DevelopmentKind, React.ReactNode>;

export function DevelopmentArt({ kind }: { kind: DevelopmentKind }) {
  return <svg viewBox="0 0 80 100" className="development-art" aria-hidden="true">
    {scenes[kind]}
    <rect x="4" y="4" width="72" height="92" rx="7" stroke="#193541" strokeWidth="8" fill="none" />
    <rect x="4" y="4" width="72" height="92" rx="7" stroke="#ffe099" strokeWidth="2.5" fill="none" />
  </svg>;
}
