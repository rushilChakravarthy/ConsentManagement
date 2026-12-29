/** Every sentence an individual can see, in each interface language. Add a language by adding a column. */
const words = {
  forMe: ['For me', 'मेरे लिए'], forOrg: ['For my organization', 'मेरे संगठन के लिए'],
  tagline: ['See who may use your data. Stop any of it, any time.', 'देखें कि आपका डेटा कौन इस्तेमाल कर सकता है। जब चाहें, रोक दें।'],
  signIn: ['Sign in', 'साइन इन करें'], signUp: ['Create account', 'खाता बनाएँ'], email: ['Email', 'ईमेल'], password: ['Password', 'पासवर्ड'],
  yourName: ['Your name', 'आपका नाम'], passwordHint: ['At least 10 characters', 'कम से कम 10 अक्षर'], forgot: ['Forgot password', 'पासवर्ड भूल गए'],
  haveAccount: ['I already have an account', 'मेरा खाता पहले से है'], signInFirst: ['Sign in to answer this request.', 'इस अनुरोध का जवाब देने के लिए साइन इन करें।'],
  forgotText: ['Enter your email. We will send a link to choose a new password.', 'अपना ईमेल लिखें। हम नया पासवर्ड चुनने का लिंक भेजेंगे।'],
  sendLink: ['Send link', 'लिंक भेजें'], linkSent: ['If that account exists, a link is on its way. It works once and ends in 15 minutes.', 'यदि वह खाता मौजूद है, तो लिंक भेज दिया गया है। यह एक बार काम करता है और 15 मिनट में बंद हो जाता है।'],
  newPassword: ['New password', 'नया पासवर्ड'], savePassword: ['Save new password', 'नया पासवर्ड सहेजें'], passwordSaved: ['Password changed. Sign in with it.', 'पासवर्ड बदल गया। उससे साइन इन करें।'],
  server: ['Server address', 'सर्वर का पता'], save: ['Save', 'सहेजें'], back: ['Back', 'वापस'], retry: ['Try again', 'फिर कोशिश करें'],

  permissions: ['Permissions', 'अनुमतियाँ'], history: ['History', 'इतिहास'], account: ['Account', 'खाता'],
  noPermissions: ['No app has asked you yet', 'अभी तक किसी ऐप ने नहीं पूछा'],
  noPermissionsText: ['When an app wants to use your data, it opens Consent Keeper. Your answers appear here.', 'जब कोई ऐप आपका डेटा इस्तेमाल करना चाहेगा, तो वह Consent Keeper खोलेगा। आपके जवाब यहाँ दिखेंगे।'],
  all: ['All', 'सभी'], active: ['Allowed', 'अनुमति है'], stopped: ['Not allowed', 'अनुमति नहीं'], needsYou: ['Needs your answer', 'आपका जवाब चाहिए'],
  nothingHere: ['Nothing in this list.', 'इस सूची में कुछ नहीं है।'],
  granted: ['Allowed', 'अनुमति है'], declined: ['Declined', 'मना किया'], withdrawn: ['Withdrawn', 'वापस लिया'], expired: ['Ended', 'समाप्त'],
  renewal_required: ['Paused until you answer', 'आपके जवाब तक रुका है'], requested: ['Not answered', 'जवाब नहीं दिया'], waiting: ['Waiting to withdraw', 'वापस लेना बाकी है'],
  waitingText: ['You are offline. This is not withdrawn yet. We will send it when you are back online.', 'आप ऑफ़लाइन हैं। यह अभी वापस नहीं हुआ है। ऑनलाइन आते ही हम इसे भेज देंगे।'],
  withdraw: ['Withdraw', 'वापस लें'], withdrawAsk: ['Stop {app} from using this?', 'क्या {app} को यह इस्तेमाल करने से रोकें?'], withdrawYes: ['Yes, withdraw', 'हाँ, वापस लें'], keep: ['Keep it', 'रहने दें'],
  withdrawnNow: ['Withdrawn. {app} must stop within 60 seconds.', 'वापस ले लिया। {app} को 60 सेकंड में रुकना होगा।'],
  waitingSent: ['You are back online. Your withdrawal went through.', 'आप फिर ऑनलाइन हैं। आपकी वापसी पूरी हो गई।'],
  withdrawAll: ['Withdraw everything from {app}', '{app} से सब कुछ वापस लें'], withdrawAllAsk: ['These will stop: {list}', 'ये रुक जाएँगे: {list}'], withdrawAllYes: ['Yes, withdraw all', 'हाँ, सब वापस लें'],
  details: ['Details', 'विवरण'], review: ['Review', 'देखें'], allowAgain: ['Allow again', 'फिर अनुमति दें'], allowNow: ['Allow this', 'अनुमति दें'], allowedNow: ['Allowed. You can withdraw any time.', 'अनुमति दी गई। आप कभी भी वापस ले सकते हैं।'],
  since: ['Since {date}', '{date} से'], until: ['Ends {date}', '{date} को समाप्त'], decidedOn: ['On {date}', '{date} को'],
  offline: ['You are offline. Showing what this phone last saw.', 'आप ऑफ़लाइन हैं। इस फ़ोन पर पिछली बार की जानकारी दिख रही है।'],
  cannotReach: ['Cannot reach the server. Check your connection, then try again. Nothing was changed.', 'सर्वर से संपर्क नहीं हो पाया। कनेक्शन जाँचें और फिर कोशिश करें। कुछ नहीं बदला।'],

  asks: ['{app} wants to use your data', '{app} आपका डेटा इस्तेमाल करना चाहता है'], from: ['From {org}', '{org} की ओर से'],
  asksAgain: ['{app} changed how it uses your data', '{app} ने आपके डेटा के इस्तेमाल का तरीका बदला है'],
  chooseEach: ['Choose for each use. Everything is off until you turn it on.', 'हर इस्तेमाल के लिए चुनें। जब तक आप चालू न करें, सब बंद है।'], noticeLanguage: ['Notice language', 'सूचना की भाषा'],
  allowThis: ['Allow', 'अनुमति दें'], confirmChoices: ['Confirm choices', 'चुनाव पक्का करें'], confirmNone: ['Confirm: allow nothing', 'पक्का करें: कोई अनुमति नहीं'], youAllow: ['You allow {n} of {total}', 'आप {total} में से {n} की अनुमति दे रहे हैं'],
  leave: ['Leave without choosing', 'बिना चुने जाएँ'], leaveNote: ['If you leave, nothing is allowed.', 'यदि आप चले जाएँ, तो कोई अनुमति नहीं दी जाती।'],
  choicesSaved: ['Your choices are saved', 'आपके चुनाव सहेज लिए गए'], noChoice: ['You did not choose. Nothing was allowed.', 'आपने नहीं चुना। कोई अनुमति नहीं दी गई।'], alreadyAnswered: ['You already answered this', 'आप इसका जवाब पहले दे चुके हैं'],
  backTo: ['Go back to {app}', '{app} पर वापस जाएँ'], theApp: ['the app', 'ऐप'], changeLater: ['You can change your mind any time in Permissions.', 'आप कभी भी अनुमतियाँ में अपना फ़ैसला बदल सकते हैं।'],
  uses: ['Uses', 'इस्तेमाल'], sharedWith: ['Seen by', 'कौन देखेगा'], keptFor: ['Kept for', 'कितने दिन रखा जाएगा'], days: ['{n} days', '{n} दिन'], lasts: ['Permission lasts', 'अनुमति की अवधि'],
  whatChanged: ['What is new', 'नया क्या है'], new_purpose: ['A new use', 'नया इस्तेमाल'], new_data: ['More data: {items}', 'और डेटा: {items}'], new_recipient: ['Also seen by: {items}', 'अब यह भी देखेंगे: {items}'], longer_retention: ['Kept longer: {a} days, now {b} days', 'ज़्यादा समय रखा जाएगा: {a} दिन से बढ़कर {b} दिन'],
  noticeSeen: ['Notice you saw (version {v})', 'आपने जो सूचना देखी (संस्करण {v})'], noticeNow: ['Current notice (version {v})', 'मौजूदा सूचना (संस्करण {v})'], notOffered: ['This app no longer asks for this.', 'यह ऐप अब यह नहीं माँगता।'],

  noHistory: ['No decisions yet', 'अभी कोई फ़ैसला नहीं'], noHistoryText: ['Every yes, no and withdrawal is kept here.', 'हर हाँ, ना और वापसी यहाँ दर्ज रहती है।'], version: ['Notice version {v}', 'सूचना संस्करण {v}'],
  language: ['App language', 'ऐप की भाषा'], phones: ['Signed-in phones', 'साइन इन किए हुए फ़ोन'], thisPhone: ['This phone', 'यह फ़ोन'], lastSeen: ['Last used {date}', 'पिछली बार {date}'], signOutPhone: ['Sign out {name}', '{name} को साइन आउट करें'], phoneOut: ['That phone is signed out.', 'वह फ़ोन साइन आउट हो गया।'],
  download: ['Download my history', 'मेरा इतिहास डाउनलोड करें'], downloadText: ['Every decision, date and notice version. Enter your password first.', 'हर फ़ैसला, तारीख और सूचना संस्करण। पहले अपना पासवर्ड लिखें।'], asJson: ['Save as JSON', 'JSON में सहेजें'], asCsv: ['Save as CSV', 'CSV में सहेजें'], fileReady: ['Your file is ready.', 'आपकी फ़ाइल तैयार है।'],
  signOut: ['Sign out', 'साइन आउट करें'], signOutWaiting: ['A withdrawal is still waiting to be sent. If you sign out now, it will not happen.', 'एक वापसी अभी भेजी जानी बाकी है। अभी साइन आउट करने पर वह नहीं होगी।'], signOutAnyway: ['Sign out anyway', 'फिर भी साइन आउट करें'],
  deleteAccount: ['Delete my account', 'मेरा खाता हटाएँ'], deleteText: ['All permissions are withdrawn. Your name and email are removed. This cannot be undone.', 'सभी अनुमतियाँ वापस ले ली जाएँगी। आपका नाम और ईमेल हटा दिया जाएगा। इसे पलटा नहीं जा सकता।'], deleteYes: ['Yes, delete my account', 'हाँ, मेरा खाता हटाएँ'], cancel: ['Cancel', 'रद्द करें'],
  selected: ['selected', 'चुना गया'], working: ['Working', 'काम चल रहा है'],
} as const

const data: Record<string, [string, string]> = {
  email: ['Email address', 'ईमेल पता'], name: ['Name', 'नाम'], phone_number: ['Phone number', 'फ़ोन नंबर'], location: ['Location', 'स्थान'], purchase_history: ['Past purchases', 'पिछली खरीदारी'],
  app_usage: ['How you use the app', 'आप ऐप कैसे इस्तेमाल करते हैं'], address: ['Home address', 'घर का पता'], date_of_birth: ['Date of birth', 'जन्म तिथि'], step_count: ['Steps', 'कदम'], heart_rate: ['Heart rate', 'हृदय गति'],
}
const errors: Record<string, string> = {
  wrong_sign_in: 'ईमेल या पासवर्ड सही नहीं है।', locked: 'बहुत बार गलत कोशिश हुई। 15 मिनट तक रुककर फिर कोशिश करें।', email_taken: 'इस ईमेल का खाता पहले से है। साइन इन करें।',
  request_used: 'इस अनुरोध का जवाब दिया जा चुका है। फिर शुरू करने के लिए ऐप पर वापस जाएँ।', request_expired: 'यह अनुरोध समाप्त हो गया। कोई अनुमति नहीं दी गई। फिर शुरू करने के लिए ऐप पर वापस जाएँ।',
  notice_changed: 'सूचना अभी बदली है। कृपया नई सूचना पढ़ें।', link_invalid: 'यह लिंक इस्तेमाल हो चुका है या समाप्त हो गया है। नया लिंक माँगें।', not_found: 'यह नहीं मिला।',
  signed_out: 'कृपया फिर से साइन इन करें।', too_many_requests: 'बहुत ज़्यादा कोशिशें हुईं। एक मिनट रुककर फिर कोशिश करें।', app_suspended: 'यह ऐप अभी अनुमति नहीं माँग सकता।',
}
export type Lang = 'en' | 'hi'
export type Key = keyof typeof words
export const say = (lang: Lang, key: Key, vars: Record<string, string | number> = {}) =>
  words[key][lang === 'hi' ? 1 : 0].replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''))
export const sayData = (lang: Lang, code: string) => data[code]?.[lang === 'hi' ? 1 : 0] ?? (code.charAt(0).toUpperCase() + code.slice(1)).replaceAll('_', ' ')
export const sayError = (lang: Lang, code: string, message: string) =>
  code === 'offline' ? say(lang, 'cannotReach') : lang === 'hi' ? errors[code] ?? 'कुछ गलत हुआ। फिर कोशिश करें।' : message
/** The words around a notice follow the notice's language when the app speaks it. */
export const nearest = (notice: string | undefined, app: Lang): Lang => (notice === 'en' || notice === 'hi' ? notice : app)
export const LANGUAGE_NAMES: Record<string, string> = { en: 'English', hi: 'हिन्दी', ta: 'தமிழ்', te: 'తెలుగు', ml: 'മലയാളം', kn: 'ಕನ್ನಡ' }
