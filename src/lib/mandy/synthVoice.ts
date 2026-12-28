/** Browser speechSynthesis fallback: prefer a warm natural female English voice. */
export function pickWarmFemaleVoice(voices: Array<{ name: string; lang: string }>): { name: string; lang: string } | null {
  const english = voices.filter((v) => /^en\b/i.test(v.lang));
  const female = english.filter((v) =>
    /female|woman|samantha|karen|moira|fiona|serena|susan|hazel|zira|veena|tessa|aria|jenny|sonia|google uk english female|microsoft.*(aria|jenny|sonia|zira|hazel)/i.test(v.name),
  );
  return (
    female.find((v) => /en-ZA/i.test(v.lang))
    || female.find((v) => /en-GB/i.test(v.lang))
    || female.find((v) => /en-US/i.test(v.lang))
    || female[0]
    || english.find((v) => /en-ZA/i.test(v.lang))
    || english.find((v) => /en-GB/i.test(v.lang))
    || english[0]
    || null
  );
}
