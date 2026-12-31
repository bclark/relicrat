// The approved RelicRat lettering and the rat head from the app icon, in the color of the text around them.
// The shapes are copied unchanged from docs/brand/wordmark-PROPOSED.svg and
// docs/design/proposals/brand-kit-v2/assets/rat-head-PROPOSED.svg. tests/brand.test.mjs compares them.
export function Lettering(){
  return <svg className="lettering" viewBox="-3 0 316 64" role="img" aria-label="RelicRat" fill="currentColor" fillRule="evenodd">
    <path transform="translate(0 6) rotate(-1 18 26)" d="M0 52V47H4V5H0V0H19C32 0 35 7 35 15C35 23 30 28 24 29L32 43Q34 47 39 47V52H27L15 30H13V47H17V52ZM13 7V23H19C24 23 26 20 26 15C26 10 24 7 19 7Z"/>
    <path transform="translate(40 5) rotate(-0.4 18 26)" d="M0 0H32V13H26L24 7H13V21H24V28H13V45H25L27 38H33V52H0V47H4V5H0Z"/>
    <path transform="translate(77 4) rotate(0 18 26)" d="M0 0H19V5H13V45H24L27 36H33V52H0V47H4V5H0Z"/>
    <path transform="translate(115 3) rotate(0 18 26)" d="M0 0H23V5H16V47H23V52H0V47H7V5H0Z"/>
    <path transform="translate(144 3) rotate(0 18 26)" d="M33 3V16H26C25 9 23 6 18 6C12 6 10 12 10 26C10 40 12 46 19 46C24 46 26 43 28 37L35 40C32 49 27 53 18 53C5 53 0 44 0 26C0 9 5 -1 18 -1C24 -1 29 1 33 3Z"/>
    <path transform="translate(184 4) rotate(0.4 18 26)" d="M0 52V47H4V5H0V0H19C32 0 35 7 35 15C35 23 30 28 24 29L32 43Q34 47 39 47V52H27L15 30H13V47H17V52ZM13 7V23H19C24 23 26 20 26 15C26 10 24 7 19 7Z"/>
    <path transform="translate(225 5) rotate(0.6 18 26)" d="M0 52V47H4L15 0H27L38 47H42V52H23V47H28L26 37H13L11 47H16V52ZM15 30H25L20 9Z"/>
    <path transform="translate(270 6) rotate(1 18 26)" d="M0 0H38V14H32L30 7H24V47H30V52H8V47H14V7H8L6 14H0Z"/>
  </svg>;
}

export function Rat(){
  return <svg className="rat" viewBox="0 0 64 64" aria-hidden="true" fill="currentColor" fillRule="evenodd">
    <path d="M23 16C22 7 13 3 7 9C0 15 2 29 11 33L8 37L16 38L12 43L22 43C21 49 17 53 12 57C25 63 42 61 49 57L42 51L43 46C48 46 52 44 55 41C62 42 65 36 60 33L54 31C53 26 49 22 44 20C51 17 53 11 49 6C45 1 38 3 35 10L33 15L29 7L25 14L22 11ZM10 14C5 18 7 27 13 29C19 31 23 24 20 18C18 13 14 11 10 14ZM43 28A2 2 0 1 0 43 32A2 2 0 1 0 43 28Z"/>
  </svg>;
}
