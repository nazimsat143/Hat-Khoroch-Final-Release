export const DEFAULT_REFERRAL_SHARE_NOTE = `⚠️ এটি কোনো জুয়া বা গেমিং সাইট নয়।
🇧🇩 হাত খরচ (Pocket Money) একটি স্বচ্ছ ও দক্ষতাভিত্তিক ডিজিটাল প্ল্যাটফর্ম—বাংলাদেশি ব্যবহারকারীদের জন্য তৈরি।

⚡ প্রতিটি সফল/অ্যাক্টিভ রেফারে রেফার বোনাস!
আপনার সক্রিয় অংশগ্রহণ ও রেফারেলের ওপরই আয়ের সুযোগ নির্ভর করবে।

✨ বর্তমান সুবিধাসমূহ:
• বন্ধুদের আমন্ত্রণ জানিয়ে সফল অ্যাক্টিভেশনে রেফারেল বোনাস
• YouTube ও Facebook ভিডিও দেখে পয়েন্ট অর্জন
• অর্জিত পয়েন্ট দিয়ে নিজের YouTube ও Facebook ভিডিও বুস্ট
• প্রকৃত ব্যবহারকারীদের মাধ্যমে অর্গানিক ভিডিও ভিউ বৃদ্ধি
• ধাপে ধাপে স্থায়ী লেভেল ও লিডারবোর্ড অগ্রগতি

🔒 নিরাপদে যুক্ত হতে নিচের অফিসিয়াল রেফারেল লিংক থেকে অ্যাপ ইনস্টল করুন:

📲 বিস্তারিত দেখতে ও Pocket Money অ্যাপ ডাউনলোড করতে নিচের লিংকে ট্যাপ করুন:`

export function resolveReferralShareNote(note: string | null | undefined): string {
  const cleaned = String(note || '').trim()
  return cleaned || DEFAULT_REFERRAL_SHARE_NOTE
}

export function buildReferralShareMessage(
  note: string | null | undefined,
  referralUrl: string
): string {
  const cleanNote = resolveReferralShareNote(note)
  const cleanUrl = String(referralUrl || '').trim()
  return cleanUrl ? `${cleanNote}\n${cleanUrl}` : cleanNote
}
