const smallNumbers = new Map<string, number>()

function registerWords(words: string, start = 0, stride = 1) {
  words.split(' ').forEach((word, index) => {
    smallNumbers.set(word.normalize('NFC'), start + index * stride)
  })
}

registerWords('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen')
registerWords('twenty thirty forty fifty sixty seventy eighty ninety', 20, 10)
registerWords('শূন্য এক দুই তিন চার পাঁচ ছয় সাত আট নয় দশ এগারো বারো তেরো চৌদ্দ পনেরো ষোলো সতেরো আঠারো উনিশ')
registerWords('বিশ একুশ বাইশ তেইশ চব্বিশ পঁচিশ ছাব্বিশ সাতাশ আটাশ ঊনত্রিশ', 20)
registerWords('ত্রিশ একত্রিশ বত্রিশ তেত্রিশ চৌত্রিশ পঁয়ত্রিশ ছত্রিশ সাঁইত্রিশ আটত্রিশ ঊনচল্লিশ', 30)
registerWords('চল্লিশ একচল্লিশ বিয়াল্লিশ তেতাল্লিশ চুয়াল্লিশ পঁয়তাল্লিশ ছেচল্লিশ সাতচল্লিশ আটচল্লিশ ঊনপঞ্চাশ', 40)
registerWords('পঞ্চাশ একান্ন বাহান্ন তিপ্পান্ন চুয়ান্ন পঞ্চান্ন ছাপ্পান্ন সাতান্ন আটান্ন ঊনষাট', 50)
registerWords('ষাট একষট্টি বাষট্টি তেষট্টি চৌষট্টি পঁয়ষট্টি ছেষট্টি সাতষট্টি আটষট্টি ঊনসত্তর', 60)
registerWords('সত্তর একাত্তর বাহাত্তর তিয়াত্তর চুয়াত্তর পঁচাত্তর ছিয়াত্তর সাতাত্তর আটাত্তর ঊনআশি', 70)
registerWords('আশি একাশি বিরাশি তিরাশি চুরাশি পঁচাশি ছিয়াশি সাতাশি আটাশি ঊননব্বই', 80)
registerWords('নব্বই একানব্বই বিরানব্বই তিরানব্বই চুরানব্বই পঁচানব্বই ছিয়ানব্বই সাতানব্বই আটানব্বই নিরানব্বই', 90)

function belowHundred(words: string[]): number | undefined {
  if (words.length === 1) return smallNumbers.get(words[0])
  if (words.length !== 2 || !/^[a-z]+$/.test(words[0]) || !/^[a-z]+$/.test(words[1])) return
  const tens = smallNumbers.get(words[0])
  const ones = smallNumbers.get(words[1])
  if (tens !== undefined && tens >= 20 && tens % 10 === 0 && ones && ones < 10) return tens + ones
}

export function parseSpokenNumber(text: string): string | null {
  const words = text.normalize('NFC').toLowerCase()
    .replace(/[.!?।]+$/, '')
    .replace(/\s+(?:taka|টাকা|pieces?|পিস|kg|কেজি)$/, '')
    .replace(/^(এক|দুই|তিন|চার|পাঁচ|ছয়|সাত|আট|নয়)শ[োত]?($|\s)/u, '$1 শত$2')
    .split(/[\s-]+/)
  const hundreds = words.findIndex(word => word === 'hundred' || word === 'শত')
  if (hundreds < 0) {
    const value = belowHundred(words)
    return value === undefined ? null : String(value)
  }
  const multiplier = belowHundred(words.slice(0, hundreds))
  if (!multiplier || multiplier > 9) return null
  const tail = words.slice(hundreds + 1)
  if (!tail.length) return String(multiplier * 100)
  const remainder = belowHundred(tail[0] === 'and' ? tail.slice(1) : tail)
  return remainder === undefined ? null : String(multiplier * 100 + remainder)
}
