/**
 * Public legal pages (PRD §10, §10.2, AUTH-04, L2, L7, L12, BR-22, ADM-09) in English, Bengali and Hindi.
 * DRAFT text pending counsel review. Grievance-officer and support details are placeholders until the
 * owner supplies them (OS-2, OS-3); never put real names, emails or phone numbers here.
 */

export const LEGAL_LANGS = ['en', 'bn', 'hi'] as const;
export type LegalLang = (typeof LEGAL_LANGS)[number];
export const LEGAL_PAGES = ['privacy', 'terms', 'grievance', 'delete-account'] as const;
export type LegalPage = (typeof LEGAL_PAGES)[number];

export const isLegalLang = (v: string): v is LegalLang => (LEGAL_LANGS as readonly string[]).includes(v);
export const isLegalPage = (v: string): v is LegalPage => (LEGAL_PAGES as readonly string[]).includes(v);

export const LANG_NAMES: Record<LegalLang, string> = { en: 'English', bn: 'বাংলা', hi: 'हिन्दी' };

export type Block = { p: string } | { ul: string[] } | { table: { head: string[]; rows: string[][] } };
export interface Section {
  h: string;
  blocks: Block[];
}
export interface LegalDoc {
  title: string;
  intro: string;
  sections: Section[];
}

export interface LegalUi {
  nav: Record<LegalPage, string>;
  language: string;
  lastUpdated: string;
  draftNote: string;
  staffLink: string;
  placeholder: string;
  /** Deletion form (delete-account page). */
  form: {
    heading: string;
    intro: string;
    phoneLabel: string;
    phoneHint: string;
    phoneInvalid: string;
    sendCode: string;
    codeSentTo: string;
    codeLabel: string;
    reasonLabel: string;
    reasonHint: string;
    submit: string;
    changeNumber: string;
    resend: string;
    devCode: string;
    doneTitle: string;
    doneBody: string;
    /** Shown under the localised DELETE_BLOCKED_* error (409): the holder retries later with a new code. */
    blockedRetry: string;
    networkError: string;
  };
}

const PH = { en: 'To be supplied', bn: 'পরে জানানো হবে', hi: 'बाद में दिया जाएगा' } as const;

// ---------------------------------------------------------------------------------------------- UI strings

export const LEGAL_UI: Record<LegalLang, LegalUi> = {
  en: {
    nav: { privacy: 'Privacy notice', terms: 'Terms of use', grievance: 'Grievance officer', 'delete-account': 'Delete your account' },
    language: 'Language',
    lastUpdated: 'Last updated: to be confirmed at launch',
    draftNote: 'Draft text pending legal review. This page is not legal advice.',
    staffLink: 'QCut staff sign-in',
    placeholder: PH.en,
    form: {
      heading: 'Request deletion here',
      intro: "Can't use the app? Confirm your phone number with a one-time code and we'll delete the account linked to it.",
      phoneLabel: 'Mobile number registered with QCut',
      phoneHint: '10-digit Indian mobile number',
      phoneInvalid: 'Enter a valid 10-digit mobile number.',
      sendCode: 'Send code',
      codeSentTo: 'We sent a 6-digit code to {phone} by WhatsApp or SMS.',
      codeLabel: 'One-time code',
      reasonLabel: 'Reason (optional)',
      reasonHint: 'Up to 300 characters. Please don’t include other people’s details.',
      submit: 'Delete my account',
      changeNumber: 'Use a different number',
      resend: 'Send a new code',
      devCode: 'Development code',
      doneTitle: 'Request received',
      doneBody:
        'We have received your deletion request. If an account exists for this number, it is deleted as described above.',
      blockedRetry: 'Your account was not deleted. Try again with a new code once that is done.',
      networkError: "We couldn't reach QCut. Check your connection and try again.",
    },
  },
  bn: {
    nav: { privacy: 'গোপনীয়তা নীতি', terms: 'ব্যবহারের শর্তাবলি', grievance: 'অভিযোগ আধিকারিক', 'delete-account': 'অ্যাকাউন্ট মুছুন' },
    language: 'ভাষা',
    lastUpdated: 'সর্বশেষ আপডেট: চালুর সময় নিশ্চিত করা হবে',
    draftNote: 'এটি খসড়া, আইনি পর্যালোচনা বাকি। এই পাতা আইনি পরামর্শ নয়।',
    staffLink: 'QCut কর্মীদের সাইন-ইন',
    placeholder: PH.bn,
    form: {
      heading: 'এখান থেকে মোছার অনুরোধ করুন',
      intro: 'অ্যাপ ব্যবহার করতে পারছেন না? একটি ওয়ান-টাইম কোড দিয়ে আপনার ফোন নম্বর নিশ্চিত করুন, আমরা সেই নম্বরের অ্যাকাউন্ট মুছে দেব।',
      phoneLabel: 'QCut-এ নথিভুক্ত মোবাইল নম্বর',
      phoneHint: '১০ সংখ্যার ভারতীয় মোবাইল নম্বর',
      phoneInvalid: 'সঠিক ১০ সংখ্যার মোবাইল নম্বর দিন।',
      sendCode: 'কোড পাঠান',
      codeSentTo: '{phone} নম্বরে হোয়াটসঅ্যাপ বা এসএমএস-এ ৬ সংখ্যার কোড পাঠানো হয়েছে।',
      codeLabel: 'ওয়ান-টাইম কোড',
      reasonLabel: 'কারণ (ঐচ্ছিক)',
      reasonHint: 'সর্বোচ্চ ৩০০ অক্ষর। অন্য কারও তথ্য লিখবেন না।',
      submit: 'আমার অ্যাকাউন্ট মুছুন',
      changeNumber: 'অন্য নম্বর ব্যবহার করুন',
      resend: 'নতুন কোড পাঠান',
      devCode: 'ডেভেলপমেন্ট কোড',
      doneTitle: 'অনুরোধ পেয়েছি',
      doneBody:
        'আপনার অ্যাকাউন্ট মোছার অনুরোধ আমরা পেয়েছি। এই নম্বরে কোনও অ্যাকাউন্ট থাকলে ওপরে যেমন বলা আছে সেভাবে মুছে ফেলা হবে।',
      blockedRetry: 'আপনার অ্যাকাউন্ট মোছা হয়নি। সেটা শেষ হলে নতুন কোড নিয়ে আবার চেষ্টা করুন।',
      networkError: 'QCut-এর সঙ্গে যোগাযোগ করা গেল না। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।',
    },
  },
  hi: {
    nav: { privacy: 'गोपनीयता सूचना', terms: 'उपयोग की शर्तें', grievance: 'शिकायत अधिकारी', 'delete-account': 'अपना खाता हटाएँ' },
    language: 'भाषा',
    lastUpdated: 'अंतिम अपडेट: लॉन्च के समय पुष्टि की जाएगी',
    draftNote: 'यह मसौदा है, कानूनी समीक्षा बाकी है। यह पेज कानूनी सलाह नहीं है।',
    staffLink: 'QCut स्टाफ़ साइन-इन',
    placeholder: PH.hi,
    form: {
      heading: 'यहाँ से हटाने का अनुरोध करें',
      intro: 'ऐप इस्तेमाल नहीं कर पा रहे? वन-टाइम कोड से अपना फ़ोन नंबर पुष्ट करें, हम उस नंबर से जुड़ा खाता हटा देंगे।',
      phoneLabel: 'QCut पर पंजीकृत मोबाइल नंबर',
      phoneHint: '10 अंकों का भारतीय मोबाइल नंबर',
      phoneInvalid: 'सही 10 अंकों का मोबाइल नंबर डालें।',
      sendCode: 'कोड भेजें',
      codeSentTo: '{phone} पर WhatsApp या SMS से 6 अंकों का कोड भेजा गया है।',
      codeLabel: 'वन-टाइम कोड',
      reasonLabel: 'कारण (वैकल्पिक)',
      reasonHint: 'अधिकतम 300 अक्षर। किसी और की जानकारी न लिखें।',
      submit: 'मेरा खाता हटाएँ',
      changeNumber: 'दूसरा नंबर इस्तेमाल करें',
      resend: 'नया कोड भेजें',
      devCode: 'डेवलपमेंट कोड',
      doneTitle: 'अनुरोध मिल गया',
      doneBody:
        'हमें आपका खाता हटाने का अनुरोध मिल गया है। अगर इस नंबर पर कोई खाता है, तो उसे ऊपर बताए तरीके से हटा दिया जाएगा।',
      blockedRetry: 'आपका खाता नहीं हटाया गया। वह पूरा होने के बाद नए कोड के साथ फिर कोशिश करें।',
      networkError: 'QCut से संपर्क नहीं हो सका। इंटरनेट कनेक्शन जाँचें और फिर कोशिश करें।',
    },
  },
};

// ---------------------------------------------------------------------------------------------- retention table (§10.2)

const RETENTION: Record<LegalLang, { head: string[]; rows: string[][] }> = {
  en: {
    head: ['Data', 'Kept in the live service', 'Sealed compliance log'],
    rows: [
      ['Account (phone, display name, consent)', 'Until you delete the account; afterwards only a hash of the phone for 30 days', '1 year from each processing'],
      ['Sessions, device and push tokens, heartbeats', 'Until signed out or 90 days unused; heartbeats 7 days', '1 year'],
      ['One-time code requests', '24 hours', 'Send log 1 year'],
      ['Queue entries and events (IDs only)', '12 months, then anonymised', '1 year'],
      ['Walk-in first name; entry note', 'Until the salon’s business day closes', '1 year'],
      ['Join location', 'Rounded to about 100 m; 7 days (only the distance is kept after that)', '1 year'],
      ['Missed turns and join restrictions', '90 days', '1 year'],
      ['Feedback', 'Comment until you delete your account; rating kept anonymised', '1 year'],
      ['Salon profile and photos', 'While active; 30 days after the salon is archived', '1 year'],
      ['Notifications', '90 days', '1 year'],
    ],
  },
  bn: {
    head: ['তথ্য', 'চালু পরিষেবায় কতদিন থাকে', 'সিল করা কমপ্লায়েন্স লগ'],
    rows: [
      ['অ্যাকাউন্ট (ফোন, নাম, সম্মতি)', 'অ্যাকাউন্ট মোছা পর্যন্ত; তারপর ৩০ দিন শুধু ফোন নম্বরের হ্যাশ', 'প্রতিটি প্রক্রিয়াকরণ থেকে ১ বছর'],
      ['সেশন, ডিভাইস ও পুশ টোকেন, হার্টবিট', 'সাইন-আউট বা ৯০ দিন অব্যবহৃত থাকা পর্যন্ত; হার্টবিট ৭ দিন', '১ বছর'],
      ['ওয়ান-টাইম কোডের অনুরোধ', '২৪ ঘণ্টা', 'পাঠানোর লগ ১ বছর'],
      ['লাইনের এন্ট্রি ও ঘটনা (শুধু আইডি)', '১২ মাস, তারপর পরিচয়হীন করা হয়', '১ বছর'],
      ['ওয়াক-ইন গ্রাহকের প্রথম নাম; এন্ট্রির নোট', 'সেলুনের সেই দিনের কাজ শেষ হওয়া পর্যন্ত', '১ বছর'],
      ['লাইনে যোগ দেওয়ার অবস্থান', 'প্রায় ১০০ মিটারে গোল করে; ৭ দিন (তারপর শুধু দূরত্ব থাকে)', '১ বছর'],
      ['মিস হওয়া পালা ও যোগদানে নিষেধাজ্ঞা', '৯০ দিন', '১ বছর'],
      ['মতামত', 'মন্তব্য অ্যাকাউন্ট মোছা পর্যন্ত; রেটিং পরিচয়হীনভাবে থাকে', '১ বছর'],
      ['সেলুনের প্রোফাইল ও ছবি', 'সক্রিয় থাকা পর্যন্ত; আর্কাইভ হওয়ার পর ৩০ দিন', '১ বছর'],
      ['নোটিফিকেশন', '৯০ দিন', '১ বছর'],
    ],
  },
  hi: {
    head: ['डेटा', 'चालू सेवा में कब तक', 'सील्ड अनुपालन लॉग'],
    rows: [
      ['खाता (फ़ोन, नाम, सहमति)', 'खाता हटाने तक; उसके बाद 30 दिन सिर्फ़ फ़ोन नंबर का हैश', 'हर प्रोसेसिंग से 1 साल'],
      ['सेशन, डिवाइस और पुश टोकन, हार्टबीट', 'साइन-आउट या 90 दिन इस्तेमाल न होने तक; हार्टबीट 7 दिन', '1 साल'],
      ['वन-टाइम कोड के अनुरोध', '24 घंटे', 'भेजने का लॉग 1 साल'],
      ['कतार की एंट्री और घटनाएँ (सिर्फ़ आईडी)', '12 महीने, फिर गुमनाम कर दी जाती हैं', '1 साल'],
      ['वॉक-इन ग्राहक का पहला नाम; एंट्री का नोट', 'सैलून का उस दिन का कारोबार बंद होने तक', '1 साल'],
      ['कतार में जुड़ने की लोकेशन', 'लगभग 100 मीटर तक गोल करके; 7 दिन (उसके बाद सिर्फ़ दूरी रहती है)', '1 साल'],
      ['छूटी बारी और जुड़ने पर रोक', '90 दिन', '1 साल'],
      ['फ़ीडबैक', 'टिप्पणी खाता हटाने तक; रेटिंग गुमनाम रूप से रहती है', '1 साल'],
      ['सैलून प्रोफ़ाइल और फ़ोटो', 'सक्रिय रहने तक; आर्काइव होने के 30 दिन बाद तक', '1 साल'],
      ['नोटिफ़िकेशन', '90 दिन', '1 साल'],
    ],
  },
};

// ---------------------------------------------------------------------------------------------- documents

const en: Record<LegalPage, LegalDoc> = {
  privacy: {
    title: 'Privacy notice',
    intro:
      'QCut is a live walk-in queue for salons and beauty parlours. This notice explains what personal data the QCut app and service collect, why, how long we keep it and the rights you have under India’s Digital Personal Data Protection Act, 2023 and its Rules.',
    sections: [
      {
        h: 'Who we are',
        blocks: [{ p: `QCut is operated by the legal entity named below (details to be supplied before launch). Legal entity: ${PH.en}. Registered address: ${PH.en}.` }],
      },
      {
        h: 'What we collect',
        blocks: [
          {
            ul: [
              'Your mobile number, which is how you sign in (by one-time code over WhatsApp or SMS).',
              'The display name you choose, your app language, the version of this notice you agreed to, and your confirmation that you are 18 or older.',
              'Device information needed to keep you signed in and send notifications (device ID, push token).',
              'Your queue entries: the salon, services, party size, any note you add, the times you joined, were called and were served, and their outcome.',
              'Location: approximate location to show salons near you; precise location only at three moments: when you join a queue, when you tap “I’m here”, and when a salon owner or QCut field agent pins the salon. Join locations are rounded to about 100 metres and kept for 7 days.',
              'Feedback you give after a visit (rating, tags, optional comment).',
              'For salon owners: the salon profile, hours, services, photos and the on-site pin.',
            ],
          },
        ],
      },
      {
        h: 'Why we use it',
        blocks: [
          {
            ul: [
              'To run the queue: place you in line, estimate your wait, call your turn and notify you.',
              'To keep the queue fair: check that people who join remotely are within reach, and limit repeated missed turns.',
              'To show salons and, where enabled, average ratings (shown only once a salon has at least 5 ratings).',
              'To keep the service secure, prevent abuse and meet legal obligations.',
            ],
          },
          { p: 'We do not sell your data, we do not use it for advertising, and we do not track you across other apps or websites.' },
        ],
      },
      {
        h: 'What salons can see',
        blocks: [
          {
            ul: [
              'Salon owners never see customers’ phone numbers. They can reach you only through an in-app nudge.',
              'Public views of a queue never show names. Salons can show only a token number and an initial on their board.',
              'Walk-in customers are not app users. A salon may type an optional first name for a walk-in; it is deleted when the salon’s business day closes.',
              'QCut does not restrict anyone by gender. Some parlours label themselves “Women & kids only”.',
            ],
          },
        ],
      },
      {
        h: 'How long we keep it',
        blocks: [
          {
            p: 'Personal data is kept in the live service for a short time, as listed below. Separately, the law (DPDP Rules, Rule 8(3)) requires certain data and logs to be kept for at least one year for limited purposes set out in the Seventh Schedule. QCut keeps that copy in a sealed, encrypted compliance log that only two authorised roles can read, only for such a request, and every read is recorded. Records are erased one year after processing.',
          },
          { table: RETENTION.en },
        ],
      },
      {
        h: 'Your rights',
        blocks: [
          {
            ul: [
              'Access: ask for a summary of the personal data we process about you.',
              'Correction and updating: change your name and language in the app, or ask us to correct other data.',
              'Erasure: delete your account in the app or on the “Delete your account” page.',
              'Withdrawal of consent: you can withdraw at any time; it does not affect processing already done.',
              'Nomination: nominate a person to exercise your rights if you die or become unable to.',
              'Grievance: complain to our grievance officer; if unresolved, you may approach the Data Protection Board of India.',
            ],
          },
        ],
      },
      {
        h: 'Age',
        blocks: [{ p: 'QCut accounts are for people aged 18 and over. Children can come along as part of an adult’s party; they do not need an account.' }],
      },
      {
        h: 'Security and breaches',
        blocks: [{ p: 'Data is encrypted in transit and stored in India. If a personal data breach affects you, we will tell you and the Data Protection Board without delay, as the law requires.' }],
      },
      {
        h: 'Contact',
        blocks: [{ p: 'Questions or complaints about your data go to our grievance officer (see the “Grievance officer” page).' }],
      },
    ],
  },
  terms: {
    title: 'Terms of use',
    intro: 'These terms apply when you use the QCut app as a customer or as a salon owner. By creating an account you agree to them.',
    sections: [
      {
        h: 'The service',
        blocks: [
          {
            p: 'QCut lets you join a salon’s walk-in queue from your phone and see your place in line. Salons run their own queue and services; QCut does not provide salon services and is not a party to what you agree with the salon, including prices.',
          },
        ],
      },
      {
        h: 'Accounts',
        blocks: [
          {
            ul: [
              'You must be 18 or older to create an account.',
              'One phone number has one role: customer or salon owner. The role is chosen once at sign-up. If you delete your account, the number stays linked to its role for 30 days.',
              'Keep your phone and one-time codes to yourself. You are responsible for activity on your account.',
            ],
          },
        ],
      },
      {
        h: 'Wait times are estimates',
        blocks: [
          {
            p: 'Wait ranges are estimates based on the line and recent service times. Salons may take walk-ins, change chairs, take breaks or close. Head over when the app tells you your turn is near.',
          },
        ],
      },
      {
        h: 'Missed turns',
        blocks: [
          {
            ul: [
              'When you are called, you have a short grace period to arrive. If you don’t, your turn may be marked as missed.',
              'You may get one chance to go back in line, within a time window, if the salon allows it.',
              'Missed turns are counted over 30 days. If too many are missed, QCut may pause your ability to join queues remotely for a cool-off period. You can still walk in.',
            ],
          },
        ],
      },
      {
        h: 'Feedback',
        blocks: [
          {
            p: 'After a completed visit you may rate the salon once, within 72 hours. Be honest and respectful. Phone numbers and links are removed from comments. QCut may hide comments or exclude ratings that break these terms or look fraudulent.',
          },
        ],
      },
      {
        h: 'Salon owners',
        blocks: [
          {
            ul: [
              'Give accurate salon details, hours, services and an on-site location pin, and keep them up to date.',
              'Run the queue fairly and keep the app open, or the counter board running, while the queue is open.',
              'Treat customer information confidentially. Walk-in names are optional; add them only with the person’s agreement.',
              'QCut verifies salons before listing them and may suspend a salon that breaks these terms.',
            ],
          },
        ],
      },
      {
        h: 'Acceptable use',
        blocks: [{ p: 'Do not misuse the service: no fake joins, spoofed locations, harassment, scraping or attempts to break security.' }],
      },
      {
        h: 'Deleting your account',
        blocks: [{ p: 'You can delete your account at any time in the app or on the “Delete your account” page. See the privacy notice for what is kept and for how long.' }],
      },
      {
        h: 'Liability and changes',
        blocks: [
          {
            p: 'QCut is provided as is. To the extent the law allows, QCut is not liable for waiting time, salon services or losses arising from them. We may update these terms and will tell you in the app about significant changes. These terms are governed by the laws of India.',
          },
        ],
      },
    ],
  },
  grievance: {
    title: 'Grievance officer',
    intro: 'If you have a complaint about QCut or about how your personal data is handled, contact our grievance officer.',
    sections: [
      {
        h: 'Contact details',
        blocks: [
          {
            table: {
              head: ['', ''],
              rows: [
                ['Name', PH.en],
                ['Designation', PH.en],
                ['Email', PH.en],
                ['Postal address', PH.en],
              ],
            },
          },
          { p: 'These details will be published before QCut collects any real data.' },
        ],
      },
      {
        h: 'How to raise a grievance',
        blocks: [
          {
            ul: [
              'Write to the grievance officer using the contact details above.',
              'Include the mobile number registered with QCut (so we can find your account), what happened, and when.',
              'Do not send one-time codes or other people’s details.',
            ],
          },
        ],
      },
      {
        h: 'What happens next',
        blocks: [
          {
            p: 'We acknowledge your grievance and respond within the time required by law (currently up to 90 days). If you are not satisfied with the outcome, you may approach the Data Protection Board of India.',
          },
        ],
      },
    ],
  },
  'delete-account': {
    title: 'Delete your QCut account',
    intro: 'You can delete your QCut account in the app or with the form on this page. This is the web deletion page for the QCut app on Google Play.',
    sections: [
      {
        h: 'Delete in the app',
        blocks: [
          {
            ul: [
              'Customers: open Account, then Delete account, and confirm.',
              'Salon owners: first close today’s queue, then open More, then Delete account, and confirm with your owner PIN.',
            ],
          },
        ],
      },
      {
        h: 'What is deleted',
        blocks: [
          {
            ul: [
              'Your account, display name, device sessions and notification tokens.',
              'If you are in a queue, you leave it. You can’t delete while you are in the chair being served.',
              'Your feedback comments. Your ratings stay, but no longer linked to you.',
              'For salon owners: the salon is archived and its profile and photos are deleted after 30 days.',
            ],
          },
        ],
      },
      {
        h: 'What is kept, and for how long',
        blocks: [
          {
            ul: [
              'A one-way hash of your phone number for 30 days, so the number keeps the same role (customer or owner) if it signs up again within that time.',
              'Queue records without your identity (IDs only), for statistics.',
              'Records the law requires us to keep, in the sealed compliance log, for 1 year from processing; then they are erased.',
            ],
          },
        ],
      },
    ],
  },
};

const bn: Record<LegalPage, LegalDoc> = {
  privacy: {
    title: 'গোপনীয়তা নীতি',
    intro:
      'QCut হল সেলুন ও বিউটি পার্লারের জন্য লাইভ ওয়াক-ইন লাইনের অ্যাপ। QCut অ্যাপ ও পরিষেবা কোন ব্যক্তিগত তথ্য নেয়, কেন নেয়, কতদিন রাখে এবং ভারতের ডিজিটাল ব্যক্তিগত তথ্য সুরক্ষা আইন, ২০২৩ ও তার বিধি অনুযায়ী আপনার কী কী অধিকার আছে, তা এখানে বলা হল।',
    sections: [
      {
        h: 'আমরা কারা',
        blocks: [{ p: `QCut পরিচালনা করে নিচে উল্লিখিত আইনি প্রতিষ্ঠান (বিবরণ চালুর আগে জানানো হবে)। প্রতিষ্ঠানের নাম: ${PH.bn}। নথিভুক্ত ঠিকানা: ${PH.bn}।` }],
      },
      {
        h: 'আমরা কী তথ্য নিই',
        blocks: [
          {
            ul: [
              'আপনার মোবাইল নম্বর, যা দিয়ে আপনি সাইন ইন করেন (হোয়াটসঅ্যাপ বা এসএমএস-এ ওয়ান-টাইম কোডের মাধ্যমে)।',
              'আপনার বেছে নেওয়া নাম, অ্যাপের ভাষা, এই নীতির যে সংস্করণে আপনি সম্মতি দিয়েছেন সেটি, আর আপনার বয়স ১৮ বা তার বেশি বলে আপনার নিশ্চিতকরণ।',
              'আপনাকে সাইন-ইন রাখা ও নোটিফিকেশন পাঠানোর জন্য দরকারি ডিভাইসের তথ্য (ডিভাইস আইডি, পুশ টোকেন)।',
              'আপনার লাইনের এন্ট্রি: কোন সেলুন, কোন পরিষেবা, কতজন, আপনার লেখা নোট, কখন যোগ দিলেন, কখন ডাক পেলেন ও কখন পরিষেবা পেলেন, আর তার ফলাফল।',
              'অবস্থান: কাছাকাছি সেলুন দেখাতে আনুমানিক অবস্থান; সঠিক অবস্থান শুধু তিনবার নেওয়া হয় — লাইনে যোগ দেওয়ার সময়, “আমি এসে গেছি” চাপার সময়, আর সেলুন মালিক বা QCut ফিল্ড এজেন্ট যখন সেলুনের পিন বসান। যোগ দেওয়ার অবস্থান প্রায় ১০০ মিটারে গোল করে ৭ দিন রাখা হয়।',
              'পরিষেবার পরে আপনার দেওয়া মতামত (রেটিং, ট্যাগ, ঐচ্ছিক মন্তব্য)।',
              'সেলুন মালিকদের ক্ষেত্রে: সেলুনের প্রোফাইল, সময়সূচি, পরিষেবা, ছবি ও দোকানে দাঁড়িয়ে নেওয়া পিন।',
            ],
          },
        ],
      },
      {
        h: 'কেন ব্যবহার করি',
        blocks: [
          {
            ul: [
              'লাইন চালাতে: আপনাকে লাইনে রাখা, অপেক্ষার সময় আন্দাজ করা, পালা এলে ডাকা ও জানানো।',
              'লাইন ন্যায্য রাখতে: দূর থেকে যাঁরা যোগ দেন তাঁরা সময়মতো পৌঁছতে পারবেন কি না দেখা, আর বারবার পালা মিস করা সীমিত রাখা।',
              'সেলুন দেখাতে এবং যেখানে চালু আছে সেখানে গড় রেটিং দেখাতে (কোনও সেলুনের অন্তত ৫টি রেটিং হলে তবেই)।',
              'পরিষেবা সুরক্ষিত রাখতে, অপব্যবহার আটকাতে ও আইনি দায়িত্ব পালন করতে।',
            ],
          },
          { p: 'আমরা আপনার তথ্য বিক্রি করি না, বিজ্ঞাপনের জন্য ব্যবহার করি না, আর অন্য অ্যাপ বা ওয়েবসাইটে আপনাকে ট্র্যাক করি না।' },
        ],
      },
      {
        h: 'সেলুন কী দেখতে পায়',
        blocks: [
          {
            ul: [
              'সেলুন মালিক কখনও গ্রাহকের ফোন নম্বর দেখতে পান না। তাঁরা শুধু অ্যাপের ভেতরের “নাজ” দিয়ে আপনাকে মনে করাতে পারেন।',
              'লাইনের সর্বজনীন দৃশ্যে কারও নাম দেখানো হয় না। সেলুন চাইলে বোর্ডে শুধু টোকেন নম্বর ও নামের প্রথম অক্ষর দেখাতে পারে।',
              'ওয়াক-ইন গ্রাহকরা অ্যাপ ব্যবহারকারী নন। সেলুন চাইলে তাঁদের প্রথম নাম লিখতে পারে; সেলুনের দিনের কাজ শেষ হলে তা মুছে যায়।',
              'QCut লিঙ্গের ভিত্তিতে কাউকে আটকায় না। কিছু পার্লার নিজেদের “শুধু মহিলা ও শিশুদের জন্য” বলে উল্লেখ করে।',
            ],
          },
        ],
      },
      {
        h: 'কতদিন রাখি',
        blocks: [
          {
            p: 'ব্যক্তিগত তথ্য চালু পরিষেবায় অল্প সময় রাখা হয়, নিচের তালিকা অনুযায়ী। এর বাইরে, আইন (ডিপিডিপি বিধি, বিধি ৮(৩)) অনুযায়ী কিছু তথ্য ও লগ সপ্তম তফসিলে বলা সীমিত কাজের জন্য অন্তত এক বছর রাখতে হয়। QCut সেই কপি একটি সিল করা, এনক্রিপ্ট করা কমপ্লায়েন্স লগে রাখে, যা কেবল দুটি অনুমোদিত পদ শুধু এমন অনুরোধের জন্য পড়তে পারে, আর প্রতিবার পড়া নথিভুক্ত হয়। প্রক্রিয়াকরণের এক বছর পরে রেকর্ড মুছে ফেলা হয়।',
          },
          { table: RETENTION.bn },
        ],
      },
      {
        h: 'আপনার অধিকার',
        blocks: [
          {
            ul: [
              'জানার অধিকার: আপনার সম্পর্কে আমরা কী তথ্য প্রক্রিয়া করি তার সারাংশ চাইতে পারেন।',
              'সংশোধন ও হালনাগাদ: অ্যাপে নিজের নাম ও ভাষা বদলাতে পারেন, বা অন্য তথ্য ঠিক করতে আমাদের বলতে পারেন।',
              'মুছে ফেলা: অ্যাপে বা “অ্যাকাউন্ট মুছুন” পাতায় অ্যাকাউন্ট মুছতে পারেন।',
              'সম্মতি প্রত্যাহার: যে কোনও সময় সম্মতি ফিরিয়ে নিতে পারেন; আগে হয়ে যাওয়া প্রক্রিয়াকরণে এর প্রভাব পড়ে না।',
              'মনোনয়ন: আপনার মৃত্যু বা অক্ষমতায় আপনার হয়ে অধিকার প্রয়োগের জন্য কাউকে মনোনীত করতে পারেন।',
              'অভিযোগ: আমাদের অভিযোগ আধিকারিকের কাছে অভিযোগ জানান; সমাধান না হলে ভারতের ডেটা প্রোটেকশন বোর্ডের কাছে যেতে পারেন।',
            ],
          },
        ],
      },
      {
        h: 'বয়স',
        blocks: [{ p: 'QCut অ্যাকাউন্ট শুধু ১৮ বছর বা তার বেশি বয়সীদের জন্য। শিশুরা কোনও প্রাপ্তবয়স্কের দলের সদস্য হিসেবে আসতে পারে; তাদের অ্যাকাউন্ট লাগে না।' }],
      },
      {
        h: 'নিরাপত্তা ও তথ্য ফাঁস',
        blocks: [{ p: 'তথ্য পাঠানোর সময় এনক্রিপ্ট করা থাকে আর ভারতেই সংরক্ষিত হয়। কোনও তথ্য ফাঁসে আপনি প্রভাবিত হলে আইন অনুযায়ী আমরা দেরি না করে আপনাকে ও ডেটা প্রোটেকশন বোর্ডকে জানাব।' }],
      },
      {
        h: 'যোগাযোগ',
        blocks: [{ p: 'আপনার তথ্য নিয়ে প্রশ্ন বা অভিযোগ থাকলে আমাদের অভিযোগ আধিকারিকের সঙ্গে যোগাযোগ করুন (“অভিযোগ আধিকারিক” পাতা দেখুন)।' }],
      },
    ],
  },
  terms: {
    title: 'ব্যবহারের শর্তাবলি',
    intro: 'গ্রাহক বা সেলুন মালিক হিসেবে QCut অ্যাপ ব্যবহার করলে এই শর্তগুলি প্রযোজ্য। অ্যাকাউন্ট খুললে আপনি এগুলিতে সম্মত হচ্ছেন।',
    sections: [
      {
        h: 'পরিষেবা',
        blocks: [
          {
            p: 'QCut দিয়ে আপনি ফোন থেকে সেলুনের ওয়াক-ইন লাইনে যোগ দিতে ও লাইনে আপনার জায়গা দেখতে পারেন। সেলুন নিজেই তার লাইন ও পরিষেবা চালায়; QCut সেলুনের পরিষেবা দেয় না, আর দাম সহ সেলুনের সঙ্গে আপনার কোনও বোঝাপড়ায় QCut পক্ষ নয়।',
          },
        ],
      },
      {
        h: 'অ্যাকাউন্ট',
        blocks: [
          {
            ul: [
              'অ্যাকাউন্ট খুলতে আপনার বয়স ১৮ বা তার বেশি হতে হবে।',
              'একটি ফোন নম্বরের একটিই ভূমিকা: গ্রাহক বা সেলুন মালিক। সাইন-আপের সময় একবারই বেছে নিতে হয়। অ্যাকাউন্ট মুছলে নম্বরটি ৩০ দিন সেই ভূমিকার সঙ্গে যুক্ত থাকে।',
              'ফোন ও ওয়ান-টাইম কোড নিজের কাছে রাখুন। আপনার অ্যাকাউন্টের কাজের দায় আপনার।',
            ],
          },
        ],
      },
      {
        h: 'অপেক্ষার সময় আন্দাজমাত্র',
        blocks: [
          {
            p: 'অপেক্ষার সময় লাইন ও সাম্প্রতিক পরিষেবার সময় দেখে আন্দাজ করা হয়। সেলুন ওয়াক-ইন নিতে পারে, চেয়ার বদলাতে পারে, বিরতি নিতে পারে বা বন্ধ করতে পারে। অ্যাপ যখন বলবে পালা কাছে, তখন রওনা দিন।',
          },
        ],
      },
      {
        h: 'পালা মিস হলে',
        blocks: [
          {
            ul: [
              'ডাক পাওয়ার পরে পৌঁছনোর জন্য অল্প সময় পাবেন। না পৌঁছলে আপনার পালা মিস বলে ধরা হতে পারে।',
              'সেলুন অনুমতি দিলে নির্দিষ্ট সময়ের মধ্যে একবার আবার লাইনে ফেরার সুযোগ পেতে পারেন।',
              'মিস হওয়া পালা ৩০ দিন ধরে গোনা হয়। বেশি মিস হলে QCut কিছুদিনের জন্য দূর থেকে লাইনে যোগ দেওয়া বন্ধ রাখতে পারে। তখনও আপনি সরাসরি সেলুনে যেতে পারেন।',
            ],
          },
        ],
      },
      {
        h: 'মতামত',
        blocks: [
          {
            p: 'পরিষেবা শেষ হলে ৭২ ঘণ্টার মধ্যে একবার সেলুনকে রেটিং দিতে পারেন। সৎ ও ভদ্র থাকুন। মন্তব্য থেকে ফোন নম্বর ও লিঙ্ক সরিয়ে দেওয়া হয়। শর্ত ভাঙলে বা জাল মনে হলে QCut মন্তব্য লুকিয়ে রাখতে বা রেটিং বাদ দিতে পারে।',
          },
        ],
      },
      {
        h: 'সেলুন মালিকদের জন্য',
        blocks: [
          {
            ul: [
              'সেলুনের সঠিক তথ্য, সময়সূচি, পরিষেবা ও দোকানে দাঁড়িয়ে নেওয়া পিন দিন এবং হালনাগাদ রাখুন।',
              'ন্যায্যভাবে লাইন চালান, আর লাইন খোলা থাকাকালীন অ্যাপ বা কাউন্টার বোর্ড চালু রাখুন।',
              'গ্রাহকের তথ্য গোপন রাখুন। ওয়াক-ইন গ্রাহকের নাম ঐচ্ছিক; তাঁর সম্মতি থাকলে তবেই লিখুন।',
              'তালিকায় তোলার আগে QCut সেলুন যাচাই করে, আর শর্ত ভাঙলে সেলুন স্থগিত করতে পারে।',
            ],
          },
        ],
      },
      {
        h: 'গ্রহণযোগ্য ব্যবহার',
        blocks: [{ p: 'পরিষেবার অপব্যবহার করবেন না: ভুয়ো যোগদান, নকল অবস্থান, হয়রানি, তথ্য স্ক্র্যাপ করা বা নিরাপত্তা ভাঙার চেষ্টা চলবে না।' }],
      },
      {
        h: 'অ্যাকাউন্ট মোছা',
        blocks: [{ p: 'যে কোনও সময় অ্যাপে বা “অ্যাকাউন্ট মুছুন” পাতায় অ্যাকাউন্ট মুছতে পারেন। কী রাখা হয় ও কতদিন, তা গোপনীয়তা নীতিতে দেখুন।' }],
      },
      {
        h: 'দায় ও পরিবর্তন',
        blocks: [
          {
            p: 'QCut যেমন আছে তেমনভাবে দেওয়া হয়। আইন যতটা অনুমতি দেয়, অপেক্ষার সময়, সেলুনের পরিষেবা বা তা থেকে হওয়া ক্ষতির দায় QCut-এর নয়। আমরা এই শর্ত বদলাতে পারি এবং বড় পরিবর্তন হলে অ্যাপে জানাব। এই শর্তাবলি ভারতের আইন অনুযায়ী পরিচালিত।',
          },
        ],
      },
    ],
  },
  grievance: {
    title: 'অভিযোগ আধিকারিক',
    intro: 'QCut বা আপনার ব্যক্তিগত তথ্য ব্যবহারের বিষয়ে অভিযোগ থাকলে আমাদের অভিযোগ আধিকারিকের সঙ্গে যোগাযোগ করুন।',
    sections: [
      {
        h: 'যোগাযোগের বিবরণ',
        blocks: [
          {
            table: {
              head: ['', ''],
              rows: [
                ['নাম', PH.bn],
                ['পদ', PH.bn],
                ['ইমেল', PH.bn],
                ['ডাক ঠিকানা', PH.bn],
              ],
            },
          },
          { p: 'QCut কোনও আসল তথ্য সংগ্রহ শুরু করার আগে এই বিবরণ প্রকাশ করা হবে।' },
        ],
      },
      {
        h: 'কীভাবে অভিযোগ জানাবেন',
        blocks: [
          {
            ul: [
              'ওপরের বিবরণ ব্যবহার করে অভিযোগ আধিকারিককে লিখুন।',
              'QCut-এ নথিভুক্ত মোবাইল নম্বর (যাতে আপনার অ্যাকাউন্ট খুঁজে পাওয়া যায়), কী হয়েছে ও কবে হয়েছে তা জানান।',
              'ওয়ান-টাইম কোড বা অন্য কারও তথ্য পাঠাবেন না।',
            ],
          },
        ],
      },
      {
        h: 'এরপর কী হবে',
        blocks: [
          {
            p: 'আমরা আপনার অভিযোগের প্রাপ্তি স্বীকার করব এবং আইনে যতটা সময় বলা আছে তার মধ্যে উত্তর দেব (বর্তমানে সর্বোচ্চ ৯০ দিন)। ফলাফলে সন্তুষ্ট না হলে ভারতের ডেটা প্রোটেকশন বোর্ডের কাছে যেতে পারেন।',
          },
        ],
      },
    ],
  },
  'delete-account': {
    title: 'আপনার QCut অ্যাকাউন্ট মুছুন',
    intro: 'অ্যাপে অথবা এই পাতার ফর্ম দিয়ে আপনার QCut অ্যাকাউন্ট মুছতে পারেন। Google Play-তে QCut অ্যাপের জন্য এটিই ওয়েবে অ্যাকাউন্ট মোছার পাতা।',
    sections: [
      {
        h: 'অ্যাপে মুছুন',
        blocks: [
          {
            ul: [
              'গ্রাহক: অ্যাকাউন্ট খুলুন, তারপর “অ্যাকাউন্ট মুছুন” চেপে নিশ্চিত করুন।',
              'সেলুন মালিক: আগে আজকের লাইন বন্ধ করুন, তারপর “আরও” থেকে “অ্যাকাউন্ট মুছুন” চেপে মালিকের পিন দিয়ে নিশ্চিত করুন।',
            ],
          },
        ],
      },
      {
        h: 'কী মোছা হয়',
        blocks: [
          {
            ul: [
              'আপনার অ্যাকাউন্ট, নাম, ডিভাইস সেশন ও নোটিফিকেশন টোকেন।',
              'আপনি কোনও লাইনে থাকলে লাইন ছেড়ে দেবেন। চেয়ারে পরিষেবা চলাকালীন মোছা যায় না।',
              'আপনার মতামতের মন্তব্য। রেটিং থেকে যায়, তবে আর আপনার সঙ্গে যুক্ত থাকে না।',
              'সেলুন মালিকদের ক্ষেত্রে: সেলুন আর্কাইভ হয়, আর ৩০ দিন পরে প্রোফাইল ও ছবি মুছে যায়।',
            ],
          },
        ],
      },
      {
        h: 'কী রাখা হয় ও কতদিন',
        blocks: [
          {
            ul: [
              '৩০ দিন আপনার ফোন নম্বরের একমুখী হ্যাশ, যাতে সেই সময়ের মধ্যে আবার সাইন-আপ করলে নম্বরটির ভূমিকা (গ্রাহক বা মালিক) একই থাকে।',
              'পরিসংখ্যানের জন্য আপনার পরিচয় ছাড়া লাইনের রেকর্ড (শুধু আইডি)।',
              'আইন অনুযায়ী যে রেকর্ড রাখতে হয়, তা সিল করা কমপ্লায়েন্স লগে প্রক্রিয়াকরণের পর ১ বছর রাখা হয়; তারপর মুছে ফেলা হয়।',
            ],
          },
        ],
      },
    ],
  },
};

const hi: Record<LegalPage, LegalDoc> = {
  privacy: {
    title: 'गोपनीयता सूचना',
    intro:
      'QCut सैलून और ब्यूटी पार्लर के लिए लाइव वॉक-इन कतार ऐप है। यह सूचना बताती है कि QCut ऐप और सेवा कौन-सा निजी डेटा लेती है, क्यों लेती है, कितने समय तक रखती है, और भारत के डिजिटल व्यक्तिगत डेटा संरक्षण अधिनियम, 2023 और उसके नियमों के तहत आपके क्या अधिकार हैं।',
    sections: [
      {
        h: 'हम कौन हैं',
        blocks: [{ p: `QCut का संचालन नीचे बताई गई कानूनी संस्था करती है (विवरण लॉन्च से पहले दिया जाएगा)। संस्था का नाम: ${PH.hi}। पंजीकृत पता: ${PH.hi}।` }],
      },
      {
        h: 'हम क्या जानकारी लेते हैं',
        blocks: [
          {
            ul: [
              'आपका मोबाइल नंबर, जिससे आप साइन इन करते हैं (WhatsApp या SMS पर वन-टाइम कोड के ज़रिए)।',
              'आपका चुना हुआ नाम, ऐप की भाषा, इस सूचना का वह संस्करण जिस पर आपने सहमति दी, और आपकी यह पुष्टि कि आपकी उम्र 18 साल या उससे ज़्यादा है।',
              'आपको साइन-इन रखने और नोटिफ़िकेशन भेजने के लिए ज़रूरी डिवाइस जानकारी (डिवाइस आईडी, पुश टोकन)।',
              'आपकी कतार की एंट्री: कौन-सा सैलून, कौन-सी सेवाएँ, कितने लोग, आपका नोट, आप कब जुड़े, कब बुलाए गए और कब सेवा मिली, और उसका नतीजा।',
              'लोकेशन: आस-पास के सैलून दिखाने के लिए अनुमानित लोकेशन; सटीक लोकेशन सिर्फ़ तीन बार ली जाती है — कतार में जुड़ते समय, “मैं पहुँच गया/गई” दबाते समय, और जब सैलून मालिक या QCut फ़ील्ड एजेंट सैलून का पिन लगाते हैं। जुड़ने की लोकेशन लगभग 100 मीटर तक गोल करके 7 दिन रखी जाती है।',
              'सेवा के बाद आपका दिया फ़ीडबैक (रेटिंग, टैग, वैकल्पिक टिप्पणी)।',
              'सैलून मालिकों के लिए: सैलून प्रोफ़ाइल, समय, सेवाएँ, फ़ोटो और दुकान पर खड़े होकर लगाया गया पिन।',
            ],
          },
        ],
      },
      {
        h: 'हम इसका उपयोग क्यों करते हैं',
        blocks: [
          {
            ul: [
              'कतार चलाने के लिए: आपको कतार में रखना, इंतज़ार का अनुमान लगाना, आपकी बारी आने पर बुलाना और सूचना देना।',
              'कतार को निष्पक्ष रखने के लिए: यह देखना कि दूर से जुड़ने वाले समय पर पहुँच सकते हैं, और बार-बार बारी छूटने को सीमित रखना।',
              'सैलून दिखाने और जहाँ चालू हो वहाँ औसत रेटिंग दिखाने के लिए (सैलून की कम से कम 5 रेटिंग होने पर ही)।',
              'सेवा को सुरक्षित रखने, दुरुपयोग रोकने और कानूनी दायित्व निभाने के लिए।',
            ],
          },
          { p: 'हम आपका डेटा बेचते नहीं, विज्ञापन के लिए इस्तेमाल नहीं करते, और दूसरे ऐप या वेबसाइटों पर आपको ट्रैक नहीं करते।' },
        ],
      },
      {
        h: 'सैलून क्या देख सकते हैं',
        blocks: [
          {
            ul: [
              'सैलून मालिक कभी भी ग्राहकों का फ़ोन नंबर नहीं देखते। वे सिर्फ़ ऐप के अंदर “नज” भेजकर आपको याद दिला सकते हैं।',
              'कतार के सार्वजनिक दृश्य में कभी नाम नहीं दिखते। सैलून अपने बोर्ड पर सिर्फ़ टोकन नंबर और नाम का पहला अक्षर दिखा सकते हैं।',
              'वॉक-इन ग्राहक ऐप उपयोगकर्ता नहीं होते। सैलून चाहे तो उनका पहला नाम लिख सकता है; सैलून का उस दिन का कारोबार बंद होने पर वह हटा दिया जाता है।',
              'QCut लिंग के आधार पर किसी को नहीं रोकता। कुछ पार्लर खुद को “सिर्फ़ महिलाएँ और बच्चे” के रूप में दर्शाते हैं।',
            ],
          },
        ],
      },
      {
        h: 'हम कितने समय तक रखते हैं',
        blocks: [
          {
            p: 'निजी डेटा चालू सेवा में थोड़े समय के लिए रखा जाता है, जैसा नीचे बताया गया है। इसके अलावा, कानून (डीपीडीपी नियम, नियम 8(3)) के अनुसार कुछ डेटा और लॉग सातवीं अनुसूची में बताए सीमित उद्देश्यों के लिए कम से कम एक साल रखने होते हैं। QCut वह प्रति एक सील्ड, एन्क्रिप्टेड अनुपालन लॉग में रखता है, जिसे सिर्फ़ दो अधिकृत भूमिकाएँ और सिर्फ़ ऐसे अनुरोध के लिए पढ़ सकती हैं, और हर बार पढ़ना दर्ज होता है। प्रोसेसिंग के एक साल बाद रिकॉर्ड मिटा दिए जाते हैं।',
          },
          { table: RETENTION.hi },
        ],
      },
      {
        h: 'आपके अधिकार',
        blocks: [
          {
            ul: [
              'जानकारी पाने का अधिकार: हम आपके बारे में कौन-सा डेटा प्रोसेस करते हैं, उसका सारांश माँग सकते हैं।',
              'सुधार और अपडेट: ऐप में अपना नाम और भाषा बदल सकते हैं, या दूसरा डेटा ठीक करने के लिए हमसे कह सकते हैं।',
              'मिटाना: ऐप में या “अपना खाता हटाएँ” पेज पर खाता हटा सकते हैं।',
              'सहमति वापस लेना: कभी भी सहमति वापस ले सकते हैं; इससे पहले हो चुकी प्रोसेसिंग पर असर नहीं पड़ता।',
              'नामांकन: अपनी मृत्यु या असमर्थता की स्थिति में अपने अधिकारों का उपयोग करने के लिए किसी को नामित कर सकते हैं।',
              'शिकायत: हमारे शिकायत अधिकारी से शिकायत करें; हल न होने पर भारत के डेटा संरक्षण बोर्ड से संपर्क कर सकते हैं।',
            ],
          },
        ],
      },
      {
        h: 'उम्र',
        blocks: [{ p: 'QCut खाते सिर्फ़ 18 साल या उससे ज़्यादा उम्र के लोगों के लिए हैं। बच्चे किसी वयस्क के समूह के सदस्य के रूप में आ सकते हैं; उन्हें खाते की ज़रूरत नहीं।' }],
      },
      {
        h: 'सुरक्षा और डेटा उल्लंघन',
        blocks: [{ p: 'डेटा भेजते समय एन्क्रिप्ट रहता है और भारत में ही रखा जाता है। अगर किसी डेटा उल्लंघन से आप प्रभावित होते हैं, तो कानून के अनुसार हम बिना देरी आपको और डेटा संरक्षण बोर्ड को बताएँगे।' }],
      },
      {
        h: 'संपर्क',
        blocks: [{ p: 'अपने डेटा से जुड़े सवाल या शिकायत के लिए हमारे शिकायत अधिकारी से संपर्क करें (“शिकायत अधिकारी” पेज देखें)।' }],
      },
    ],
  },
  terms: {
    title: 'उपयोग की शर्तें',
    intro: 'ग्राहक या सैलून मालिक के रूप में QCut ऐप इस्तेमाल करने पर ये शर्तें लागू होती हैं। खाता बनाकर आप इनसे सहमत होते हैं।',
    sections: [
      {
        h: 'सेवा',
        blocks: [
          {
            p: 'QCut से आप फ़ोन से सैलून की वॉक-इन कतार में जुड़ सकते हैं और कतार में अपनी जगह देख सकते हैं। सैलून अपनी कतार और सेवाएँ खुद चलाते हैं; QCut सैलून सेवाएँ नहीं देता और दाम सहित सैलून के साथ आपकी किसी भी सहमति में पक्ष नहीं है।',
          },
        ],
      },
      {
        h: 'खाते',
        blocks: [
          {
            ul: [
              'खाता बनाने के लिए आपकी उम्र 18 साल या उससे ज़्यादा होनी चाहिए।',
              'एक फ़ोन नंबर की एक ही भूमिका होती है: ग्राहक या सैलून मालिक। यह साइन-अप के समय एक बार चुनी जाती है। खाता हटाने पर नंबर 30 दिन तक उसी भूमिका से जुड़ा रहता है।',
              'अपना फ़ोन और वन-टाइम कोड किसी को न दें। आपके खाते पर होने वाली गतिविधि की ज़िम्मेदारी आपकी है।',
            ],
          },
        ],
      },
      {
        h: 'इंतज़ार का समय अनुमान है',
        blocks: [
          {
            p: 'इंतज़ार का समय कतार और हाल की सेवाओं के समय से अनुमानित होता है। सैलून वॉक-इन ले सकते हैं, कुर्सियाँ बदल सकते हैं, ब्रेक ले सकते हैं या बंद कर सकते हैं। जब ऐप बताए कि आपकी बारी पास है, तब निकल पड़ें।',
          },
        ],
      },
      {
        h: 'बारी छूटने पर',
        blocks: [
          {
            ul: [
              'बुलाए जाने के बाद पहुँचने के लिए थोड़ा समय मिलता है। न पहुँचने पर आपकी बारी छूटी हुई मानी जा सकती है।',
              'सैलून अनुमति दे तो तय समय के अंदर एक बार फिर कतार में लौटने का मौका मिल सकता है।',
              'छूटी बारियाँ 30 दिनों में गिनी जाती हैं। बहुत ज़्यादा बारियाँ छूटने पर QCut कुछ समय के लिए दूर से कतार में जुड़ना रोक सकता है। तब भी आप सीधे सैलून जा सकते हैं।',
            ],
          },
        ],
      },
      {
        h: 'फ़ीडबैक',
        blocks: [
          {
            p: 'सेवा पूरी होने के बाद 72 घंटे के अंदर आप सैलून को एक बार रेटिंग दे सकते हैं। ईमानदार और शालीन रहें। टिप्पणियों से फ़ोन नंबर और लिंक हटा दिए जाते हैं। शर्तें तोड़ने वाली या फ़र्ज़ी लगने वाली टिप्पणियाँ QCut छिपा सकता है या रेटिंग हटा सकता है।',
          },
        ],
      },
      {
        h: 'सैलून मालिकों के लिए',
        blocks: [
          {
            ul: [
              'सैलून की सही जानकारी, समय, सेवाएँ और दुकान पर लगाया गया पिन दें और उसे अपडेट रखें।',
              'कतार निष्पक्ष तरीके से चलाएँ, और कतार खुली रहने तक ऐप या काउंटर बोर्ड चालू रखें।',
              'ग्राहकों की जानकारी गोपनीय रखें। वॉक-इन ग्राहक का नाम वैकल्पिक है; उनकी सहमति हो तभी लिखें।',
              'लिस्ट करने से पहले QCut सैलून की जाँच करता है, और शर्तें तोड़ने पर सैलून को निलंबित कर सकता है।',
            ],
          },
        ],
      },
      {
        h: 'स्वीकार्य उपयोग',
        blocks: [{ p: 'सेवा का दुरुपयोग न करें: फ़र्ज़ी जुड़ना, नकली लोकेशन, उत्पीड़न, डेटा स्क्रैप करना या सुरक्षा तोड़ने की कोशिश मना है।' }],
      },
      {
        h: 'खाता हटाना',
        blocks: [{ p: 'आप कभी भी ऐप में या “अपना खाता हटाएँ” पेज पर खाता हटा सकते हैं। क्या रखा जाता है और कितने समय तक, यह गोपनीयता सूचना में देखें।' }],
      },
      {
        h: 'दायित्व और बदलाव',
        blocks: [
          {
            p: 'QCut जैसा है वैसा दिया जाता है। कानून जितनी अनुमति देता है, उस हद तक इंतज़ार के समय, सैलून सेवाओं या उनसे होने वाले नुकसान के लिए QCut ज़िम्मेदार नहीं है। हम ये शर्तें बदल सकते हैं और बड़े बदलाव ऐप में बताएँगे। ये शर्तें भारत के कानूनों के अधीन हैं।',
          },
        ],
      },
    ],
  },
  grievance: {
    title: 'शिकायत अधिकारी',
    intro: 'QCut या आपके निजी डेटा के इस्तेमाल को लेकर कोई शिकायत हो तो हमारे शिकायत अधिकारी से संपर्क करें।',
    sections: [
      {
        h: 'संपर्क विवरण',
        blocks: [
          {
            table: {
              head: ['', ''],
              rows: [
                ['नाम', PH.hi],
                ['पद', PH.hi],
                ['ईमेल', PH.hi],
                ['डाक पता', PH.hi],
              ],
            },
          },
          { p: 'QCut कोई भी असली डेटा इकट्ठा करना शुरू करे, उससे पहले ये विवरण प्रकाशित किए जाएँगे।' },
        ],
      },
      {
        h: 'शिकायत कैसे करें',
        blocks: [
          {
            ul: [
              'ऊपर दिए विवरण पर शिकायत अधिकारी को लिखें।',
              'QCut पर पंजीकृत मोबाइल नंबर (ताकि आपका खाता मिल सके), क्या हुआ और कब हुआ, यह बताएँ।',
              'वन-टाइम कोड या किसी और की जानकारी न भेजें।',
            ],
          },
        ],
      },
      {
        h: 'आगे क्या होगा',
        blocks: [
          {
            p: 'हम आपकी शिकायत मिलने की पुष्टि करेंगे और कानून में तय समय के अंदर जवाब देंगे (अभी अधिकतम 90 दिन)। नतीजे से संतुष्ट न हों तो आप भारत के डेटा संरक्षण बोर्ड से संपर्क कर सकते हैं।',
          },
        ],
      },
    ],
  },
  'delete-account': {
    title: 'अपना QCut खाता हटाएँ',
    intro: 'आप ऐप में या इस पेज के फ़ॉर्म से अपना QCut खाता हटा सकते हैं। Google Play पर QCut ऐप के लिए यही वेब पर खाता हटाने का पेज है।',
    sections: [
      {
        h: 'ऐप में हटाएँ',
        blocks: [
          {
            ul: [
              'ग्राहक: खाता खोलें, फिर “खाता हटाएँ” दबाकर पुष्टि करें।',
              'सैलून मालिक: पहले आज की कतार बंद करें, फिर “और” में “खाता हटाएँ” दबाकर मालिक पिन से पुष्टि करें।',
            ],
          },
        ],
      },
      {
        h: 'क्या हटाया जाता है',
        blocks: [
          {
            ul: [
              'आपका खाता, नाम, डिवाइस सेशन और नोटिफ़िकेशन टोकन।',
              'अगर आप किसी कतार में हैं, तो आप उससे निकल जाते हैं। कुर्सी पर सेवा चलते समय खाता नहीं हटाया जा सकता।',
              'आपकी फ़ीडबैक टिप्पणियाँ। रेटिंग रहती है, लेकिन आपसे जुड़ी नहीं रहती।',
              'सैलून मालिकों के लिए: सैलून आर्काइव हो जाता है और 30 दिन बाद उसकी प्रोफ़ाइल और फ़ोटो हटा दी जाती हैं।',
            ],
          },
        ],
      },
      {
        h: 'क्या रखा जाता है और कितने समय तक',
        blocks: [
          {
            ul: [
              '30 दिन तक आपके फ़ोन नंबर का एकतरफ़ा हैश, ताकि उस दौरान दोबारा साइन-अप करने पर नंबर की भूमिका (ग्राहक या मालिक) वही रहे।',
              'आँकड़ों के लिए आपकी पहचान के बिना कतार के रिकॉर्ड (सिर्फ़ आईडी)।',
              'कानून के अनुसार जो रिकॉर्ड रखने ज़रूरी हैं, वे सील्ड अनुपालन लॉग में प्रोसेसिंग के 1 साल तक रखे जाते हैं; फिर मिटा दिए जाते हैं।',
            ],
          },
        ],
      },
    ],
  },
};

export const LEGAL_DOCS: Record<LegalLang, Record<LegalPage, LegalDoc>> = { en, bn, hi };
