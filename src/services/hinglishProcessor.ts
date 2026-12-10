import { LanguageCode } from '../types/voice';

const ENGLISH_FILLERS =
  /\b(um+|uh+|er+|erm+|ah+|hmm+|you know|sort of|kind of|i mean)\b/gi;
const HINGLISH_FILLERS =
  /\b(um+|uh+|er+|ah+|hmm+|matlab|basically|actually|you know)\b/gi;
const HINDI_FILLERS = /(?:^|\s)(उम्म+|आह+|हम्म+|मतलब(?=\s|,|।|$))(?=\s|,|।|$)/g;

// Common Devanagari-to-Roman transliteration map for hybrid Hinglish output
// when speech engine outputs Devanagari words during Hinglish dictation
const DEVANAGARI_HINDI_PHRASE_MAP: Array<[RegExp, string]> = [
  [/नमस्ते/g, 'namaste'],
  [/हाँ/g, 'haan'],
  [/हां/g, 'haan'],
  [/नहीं/g, 'nahi'],
  [/कैसे हो/g, 'kaise ho'],
  [/कैसे हैं/g, 'kaise hain'],
  [/क्या हाल है/g, 'kya haal hai'],
  [/ठीक है/g, 'theek hai'],
  [/बहुत अच्छा/g, 'bahut accha'],
  [/अच्छा/g, 'accha'],
  [/मुझे/g, 'mujhe'],
  [/हम/g, 'hum'],
  [/आप/g, 'aap'],
  [/तुम/g, 'tum'],
  [/अभी/g, 'abhi'],
  [/कल/g, 'kal'],
  [/आज/g, 'aaj'],
  [/काम/g, 'kaam'],
  [/मीटिंग/g, 'meeting'],
  [/प्रोजेक्ट/g, 'project'],
  [/रिपोर्ट/g, 'report'],
  [/भेज दो/g, 'bhej do'],
  [/करना है/g, 'karna hai'],
  [/हो गया/g, 'ho gaya'],
  [/समझ/g, 'samajh'],
  [/धन्यवाद/g, 'dhanyavaad'],
  [/शुक्रिया/g, 'shukriya'],
  [/चलो/g, 'chalo'],
  [/देखते हैं/g, 'dekhte hain'],
  [/बताओ/g, 'batao'],
  [/सुनो/g, 'suno'],
  [/और/g, 'aur'],
  [/लेकिन/g, 'lekin'],
  [/क्योंकि/g, 'kyunki'],
  [/अगर/g, 'agar'],
  [/तो/g, 'toh'],
  [/भी/g, 'bhi'],
  [/है/g, 'hai'],
  [/हैं/g, 'hain'],
  [/था/g, 'tha'],
  [/में/g, 'mein'],
  [/पर/g, 'par'],
  [/से/g, 'se'],
  [/को/g, 'ko'],
  [/का/g, 'ka'],
  [/की/g, 'ki'],
  [/के/g, 'ke'],
];

// Spoken Romanized Hindi -> Proper Devanagari Hindi phrase & word lexicon
const ROMAN_TO_DEVANAGARI_PHRASES: Array<[RegExp, string]> = [
  [/\bkya haal hai\b/gi, 'क्या हाल है'],
  [/\bkaise ho\b/gi, 'कैसे हो'],
  [/\bkaise hain\b/gi, 'कैसे हैं'],
  [/\btheek hai\b/gi, 'ठीक है'],
  [/\bthik hai\b/gi, 'ठीक है'],
  [/\bbahut accha\b/gi, 'बहुत अच्छा'],
  [/\bbohot accha\b/gi, 'बहुत अच्छा'],
  [/\bbhej do\b/gi, 'भेज दो'],
  [/\bkarna hai\b/gi, 'करना है'],
  [/\bho gaya\b/gi, 'हो गया'],
  [/\bho gayi\b/gi, 'हो गई'],
  [/\bdekhte hain\b/gi, 'देखते हैं'],
  [/\bmaaf kijiye\b/gi, 'माफ़ कीजिए'],
  [/\bshukriya\b/gi, 'शुक्रिया'],
  [/\bdhanyavaad\b/gi, 'धन्यवाद'],
  [/\bdhanyawad\b/gi, 'धन्यवाद'],
  [/\bnamaste\b/gi, 'नमस्ते'],
  [/\bnamaskar\b/gi, 'नमस्कार'],
];

const ROMAN_TO_DEVANAGARI_WORDS: Record<string, string> = {
  haan: 'हाँ',
  han: 'हाँ',
  nahi: 'नहीं',
  nahin: 'नहीं',
  accha: 'अच्छा',
  achha: 'अच्छा',
  bura: 'बुरा',
  mujhe: 'मुझे',
  main: 'मैं',
  hum: 'हम',
  aap: 'आप',
  tum: 'तुम',
  tu: 'तू',
  woh: 'वह',
  yeh: 'यह',
  mera: 'मेरा',
  meri: 'मेरी',
  mere: 'मेरे',
  hamara: 'हमारा',
  hamari: 'हमारी',
  aapka: 'आपका',
  aapki: 'आपकी',
  tumhara: 'तुम्हारा',
  abhi: 'अभी',
  kal: 'कल',
  aaj: 'आज',
  parso: 'परसों',
  subah: 'सुबह',
  shaam: 'शाम',
  raat: 'रात',
  din: 'दिन',
  samay: 'समय',
  waqt: 'वक्त',
  kaam: 'काम',
  ghar: 'घर',
  baat: 'बात',
  log: 'लोग',
  dost: 'दोस्त',
  paani: 'पानी',
  khana: 'खाना',
  paisa: 'पैसा',
  meeting: 'मीटिंग',
  office: 'ऑफ़िस',
  project: 'प्रोजेक्ट',
  report: 'रिपोर्ट',
  samajh: 'समझ',
  chalo: 'चलो',
  batao: 'बताओ',
  bataiye: 'बताइए',
  suno: 'सुनो',
  suniye: 'सुनिए',
  dekho: 'देखो',
  dekhiye: 'देखिए',
  jaana: 'जाना',
  jana: 'जाना',
  aana: 'आना',
  ana: 'आना',
  karna: 'करना',
  karni: 'करनी',
  karo: 'करो',
  kijiye: 'कीजिए',
  bolna: 'बोलना',
  likhna: 'लिखना',
  padhna: 'पढ़ना',
  sunna: 'सुनना',
  dekhna: 'देखना',
  milna: 'मिलना',
  rahna: 'रहना',
  chahiye: 'चाहिए',
  sakta: 'सकता',
  sakti: 'सकती',
  sakte: 'सकते',
  raha: 'रहा',
  rahi: 'रही',
  rahe: 'रहे',
  gaya: 'गया',
  gayi: 'गई',
  gaye: 'गए',
  diya: 'दिया',
  liya: 'लिया',
  kiya: 'किया',
  hua: 'हुआ',
  hui: 'हुई',
  hue: 'हुए',
  bahut: 'बहुत',
  bohot: 'बहुत',
  jyada: 'ज़्यादा',
  zyada: 'ज़्यादा',
  kam: 'कम',
  sab: 'सब',
  kuch: 'कुछ',
  koi: 'कोई',
  kya: 'क्या',
  kaise: 'कैसे',
  kaisi: 'कैसी',
  kab: 'कब',
  kahan: 'कहाँ',
  kyon: 'क्यों',
  kyun: 'क्यों',
  kaun: 'कौन',
  aur: 'और',
  lekin: 'लेकिन',
  par: 'पर',
  magar: 'मगर',
  kyunki: 'क्योंकि',
  agar: 'अगर',
  toh: 'तो',
  bhi: 'भी',
  hi: 'ही',
  hai: 'है',
  hain: 'हैं',
  hoon: 'हूँ',
  hun: 'हूँ',
  tha: 'था',
  the: 'थे',
  thi: 'थी',
  mein: 'में',
  se: 'से',
  ko: 'को',
  ka: 'का',
  ki: 'की',
  ke: 'के',
  ne: 'ने',
  liye: 'लिए',
  saath: 'साथ',
  baad: 'बाद',
  pehle: 'पहले',
  andar: 'अंदर',
  bahar: 'बाहर',
  upar: 'ऊपर',
  neeche: 'नीचे',
  naya: 'नया',
  nayi: 'नई',
  purana: 'पुराना',
  zaroori: 'ज़रूरी',
  jaroori: 'ज़रूरी',
  bilkul: 'बिल्कुल',
  shayad: 'शायद',
  sirf: 'सिर्फ़',
  kewal: 'केवल',
  ya: 'या',
};

const DEVANAGARI_CHAR_MAP: Record<string, string> = {
  अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au',
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'v',
  श: 'sh', ष: 'sh', स: 's', ह: 'h',
  'ा': 'a', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au',
  'ं': 'n', 'ँ': 'n', '्': '', '़': '', '।': '.',
};

export function transliterateDevanagariToHinglish(input: string): string {
  let out = input;
  for (const [pattern, replacement] of DEVANAGARI_HINDI_PHRASE_MAP) {
    out = out.replace(pattern, replacement);
  }
  if (/[\u0900-\u097F]/.test(out)) {
    let converted = '';
    for (const ch of out) {
      converted += DEVANAGARI_CHAR_MAP[ch] ?? ch;
    }
    out = converted;
  }
  return out;
}

export function transliterateRomanHindiToDevanagari(input: string): string {
  let out = input;
  for (const [pattern, replacement] of ROMAN_TO_DEVANAGARI_PHRASES) {
    out = out.replace(pattern, replacement);
  }
  // Convert individual Romanized Hindi words cleanly without touching English words outside lexicon
  out = out.replace(/\b([A-Za-z]+)\b/g, (word) => {
    const lower = word.toLowerCase();
    return ROMAN_TO_DEVANAGARI_WORDS[lower] ?? word;
  });
  return out;
}

function isLikelyQuestion(sentence: string, language: LanguageCode): boolean {
  const s = sentence.trim().toLowerCase();
  if (!s) return false;
  if (language === 'hi' || /[\u0900-\u097F]/.test(s)) {
    return /^(क्या|कैसे|कैसी|कब|कहाँ|क्यों|कौन|किसने|किसको|कितना|कितने)/.test(s) ||
      /(क्या|कैसे|कब|कहाँ|क्यों|कौन)\s*\?*$/.test(s);
  }
  return (
    /^(what|why|how|when|where|who|whom|whose|which|can|could|would|should|will|shall|do|does|did|is|are|am|was|were|have|has|had|kya|kaise|kaisi|kyon|kyun|kab|kahan|kaun)\b/.test(
      s
    ) || /\b(right|correct|na|kya)\s*$/.test(s)
  );
}

function capitalizeEnglishOrHinglishSentences(text: string): string {
  // Capitalize standalone "i" and contractions ("i'm", "i'll", "i've", "i'd")
  let out = text.replace(/\bi(?=('m|'ll|'ve|'d)\b|\b)/g, 'I');

  // Capitalize the very first alphabetic character and any letter following terminal punctuation or newline
  out = out.replace(/(^|[.!?]\s+|\n+)([a-z])/g, (_, prefix: string, ch: string) => {
    return `${prefix}${ch.toUpperCase()}`;
  });
  return out;
}

/**
 * Clean Mode (Deterministic local punctuation, capitalization, filler removal & script formatting).
 * Never pretends to be neural AI grammar correction.
 */
export function formatCleanTranscript(
  rawText: string,
  language: LanguageCode,
  options: { autoPunctuation?: boolean; removeFillerWords?: boolean } = {}
): string {
  const autoPunctuation = options.autoPunctuation ?? true;
  const removeFillerWords = options.removeFillerWords ?? true;

  // Normalize spaces while preserving intentional paragraph breaks
  let text = rawText
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!text) return '';

  if (language === 'hinglish') {
    text = transliterateDevanagariToHinglish(text);
  } else if (language === 'hi') {
    text = transliterateRomanHindiToDevanagari(text);
  }

  if (removeFillerWords) {
    if (language === 'hi') {
      text = text.replace(HINDI_FILLERS, ' ');
    } else if (language === 'hinglish') {
      text = text.replace(HINGLISH_FILLERS, '');
    } else {
      text = text.replace(ENGLISH_FILLERS, '');
    }
    text = text
      .replace(/\s*,\s*,+/g, ',')
      .replace(/^[,;\s]+/gm, '')
      .replace(/[ \t]+/g, ' ')
      .trim();
  }

  // Clean spacing around punctuation
  text = text
    .replace(/\s+([,.;!?।])/g, '$1')
    .replace(/([,.;!?।])([^\s\n"'”’)\]])/g, '$1 $2')
    .replace(/[ \t]+/g, ' ')
    .trim();

  if (!text) return '';

  if (autoPunctuation) {
    const paragraphs = text.split(/\n+/);
    const formattedParagraphs = paragraphs.map((para) => {
      const trimmed = para.trim();
      if (!trimmed) return '';

      const hasDevanagari = /[\u0900-\u097F]/.test(trimmed);
      let working = trimmed;

      // In Hindi mode or Devanagari text, normalize ASCII periods at end of sentences to Purna Viram (।)
      if (language === 'hi' || hasDevanagari) {
        working = working.replace(/\.(?=\s|$)/g, '।');
      }

      const lastChar = working.slice(-1);
      if (!['.', '!', '?', '।'].includes(lastChar)) {
        if (isLikelyQuestion(working, language)) {
          working += '?';
        } else {
          working += language === 'hi' || hasDevanagari ? '।' : '.';
        }
      }

      if (language !== 'hi' && !hasDevanagari) {
        working = capitalizeEnglishOrHinglishSentences(working);
      }

      return working;
    });

    text = formattedParagraphs.filter(Boolean).join('\n\n');
  }

  return text;
}

export function postProcessTranscript(
  rawText: string,
  language: LanguageCode,
  options: { autoPunctuation: boolean; removeFillerWords: boolean }
): string {
  return formatCleanTranscript(rawText, language, options);
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function deriveTitle(text: string, language: LanguageCode): string {
  const clean = text.replace(/[\n\r]+/g, ' ').trim();
  if (!clean) {
    if (language === 'hi') return 'नया हिंदी नोट';
    if (language === 'hinglish') return 'Hinglish Voice Note';
    return 'Untitled Voice Note';
  }
  const words = clean.split(/\s+/).slice(0, 7).join(' ');
  return clean.split(/\s+/).length > 7 ? `${words}…` : words;
}
