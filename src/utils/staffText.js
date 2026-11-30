// Arabic for the staff and display screens, keyed by the English text.
// L('Call Next') returns English unless the interface language is Arabic.
// Anything missing here simply stays in English.
let lang = 'en'
export const setStaffLang = l => { lang = l }

export function L(text, params) {
  let out = (lang === 'ar' && AR[text]) || text
  for (const [k, v] of Object.entries(params || {})) out = out.replace(`{${k}}`, v)
  return out
}

const AR = {
  // Confirmations
  'Close': 'إغلاق', 'Undo': 'تراجع', 'Signed in': 'تم تسجيل الدخول', 'Signed out': 'تم تسجيل الخروج', 'Back online': 'عاد الاتصال', 'Deleted': 'تم الحذف',
  'Connection lost. Trying to reconnect…': 'انقطع الاتصال. جارٍ إعادة المحاولة…', 'No answer from the server. Check your connection and try again.': 'لا يوجد رد من الخادم. تحقق من الاتصال وحاول مجدداً.',
  'You are at {room}': 'أنت الآن في {room}', 'You left {room}': 'غادرت {room}', '{n} called to {room}': 'تم نداء {n} إلى {room}', '{n} announced again': 'تم نداء {n} مرة أخرى',
  '{n} skipped': 'تم تخطي {n}', '{n} finished': 'انتهى {n}', '{n} sent to {room}': 'تم إرسال {n} إلى {room}', '{n} is on hold': '{n} معلّق', '{n} is waiting again': 'عاد {n} إلى الانتظار',
  '{n} changed to {name}': 'تم تغيير {n} إلى {name}', 'Someone else already called that patient': 'تم نداء هذا المريض من شباك آخر', 'Done. Nobody else is waiting for you.': 'تم. لا يوجد مرضى آخرون بانتظارك.',
  'Nobody is waiting for {room}': 'لا أحد ينتظر {room}', 'Counter open': 'الشباك مفتوح', 'Counter closed': 'الشباك مغلق', 'Counter added. Give it a name.': 'تمت إضافة شباك. اكتب اسمه.',
  'Now showing on the TV': 'يظهر الآن على الشاشة', 'Removed from the TV': 'أُزيل من الشاشة', 'Queue cleared. Numbers start again from 1.': 'تم مسح الطابور. يبدأ الترقيم من 1.', 'File downloaded': 'تم تنزيل الملف',
  'Allow pop-ups for this site to print the report': 'اسمح بالنوافذ المنبثقة لطباعة التقرير', 'Branch added': 'تمت إضافة الفرع', 'Connection added': 'تمت إضافة الربط', 'Visit type added': 'تمت إضافة نوع الزيارة',

  // Guidance
  'Your counter is closed': 'شباكك مغلق', 'Patients cannot be called here until you open it.': 'لا يمكن نداء المرضى هنا حتى تفتحه.', 'Open counter': 'فتح الشباك', '{n} is with you': '{n} معك الآن',
  'When you finish, press Send To… and choose the next room.': 'عند الانتهاء، اضغط «إرسال إلى…» واختر الغرفة التالية.', 'When you finish, press Complete.': 'عند الانتهاء، اضغط «إنهاء».',
  'Next patient: {n}': 'المريض التالي: {n}', 'Press Call Next when you are ready.': 'اضغط «نداء التالي» عندما تكون جاهزاً.', 'Nobody is waiting for you': 'لا أحد بانتظارك',
  'New patients appear here by themselves. You do not need to refresh.': 'يظهر المرضى الجدد هنا تلقائياً دون تحديث الصفحة.',
  'Say the number again': 'إعادة نطق الرقم', 'Patient did not come': 'لم يحضر المريض', 'Keep aside for now': 'إبقاؤه جانباً مؤقتاً', 'Visit is over': 'انتهت الزيارة', 'Next room, or finish': 'الغرفة التالية أو الإنهاء', 'Straight to another room': 'مباشرة إلى غرفة أخرى',
  '1. Choose the room you are working in. 2. Type your name. 3. Press Join.': '1. اختر الغرفة التي تعمل فيها. 2. اكتب اسمك. 3. اضغط انضمام.', '{name} is working here': '{name} يعمل هنا', 'Free': 'متاح', 'Nobody has joined': 'لم ينضم أحد',
  '? Help': '؟ مساعدة', 'How to use this': 'طريقة الاستخدام', 'Got it': 'فهمت', 'Keyboard shortcuts': 'اختصارات لوحة المفاتيح',
  '1. Choose your room. 2. Press Call Next. 3. When you finish, press Send To… and choose where the patient goes.': '1. اختر غرفتك. 2. اضغط «نداء التالي». 3. عند الانتهاء اضغط «إرسال إلى…» واختر وجهة المريض.',
  'Calls the next patient to your room. Their number is spoken and shown on the TV.': 'ينادي المريض التالي إلى غرفتك. يُنطق رقمه ويظهر على الشاشة.', 'Says the same number again if nobody came.': 'يعيد نطق الرقم نفسه إذا لم يحضر أحد.',
  'When you are done, choose the next room. The patient goes into that waiting list.': 'عند الانتهاء اختر الغرفة التالية، فينتقل المريض إلى قائمة انتظارها.', 'The visit is over and the patient can leave. It is at the bottom of Send To…': 'انتهت الزيارة ويمكن للمريض المغادرة. تجده أسفل قائمة «إرسال إلى…».',
  'Keeps the patient aside, for example while eye drops work. Press Resume to bring them back.': 'يبقي المريض جانباً، مثلاً حتى يعمل مفعول القطرة. اضغط «استئناف» لإعادته.', 'The patient did not come. You can undo it.': 'لم يحضر المريض. يمكنك التراجع.',
  'Sends the patient straight to another room, or changes the visit type.': 'يرسل المريض مباشرة إلى غرفة أخرى أو يغيّر نوع الزيارة.',
  'Get your clinic ready': 'جهّز عيادتك', '{done} of {total} done': 'تم {done} من {total}', 'Hide': 'إخفاء', 'Open': 'فتح', 'Add your logo': 'أضف شعارك', 'It appears on the kiosk and the TV.': 'يظهر على جهاز التذاكر والشاشة.',
  'Choose a voice': 'اختر الصوت', 'Pick a speaker and press Test Voice.': 'اختر متحدثاً واضغط اختبار الصوت.', 'Connect the TV': 'وصّل الشاشة', 'On the TV, open {address} and sign in with the screen password.': 'على الشاشة، افتح {address} وسجّل الدخول بكلمة مرور الشاشة.',
  'Connect the kiosk': 'وصّل جهاز التذاكر', 'On the kiosk, open {address} and sign in with the kiosk password.': 'على الجهاز، افتح {address} وسجّل الدخول بكلمة مرور جهاز التذاكر.', 'Staff join their rooms': 'انضمام الموظفين إلى غرفهم',
  'On each computer, open Operate Counter, choose the room and type a name.': 'على كل جهاز، افتح «تشغيل الشباك» واختر الغرفة واكتب الاسم.',
  'I work here. Call patients to my room.': 'أعمل هنا. أنادي المرضى إلى غرفتي.', 'See every room at once.': 'رؤية كل الغرف معاً.', 'Patients take a ticket here.': 'يأخذ المرضى التذاكر من هنا.', 'TV screen': 'شاشة التلفاز',
  'Shows and speaks the numbers.': 'تعرض الأرقام وتنطقها.', 'Track a ticket': 'تتبع تذكرة', 'Find your place in the queue.': 'اعرف ترتيبك في الطابور.',

  // Page explanations
  'Clinic Setup': 'إعداد العيادة', 'Activity': 'النشاط', 'Visit types': 'أنواع الزيارات', 'Connections': 'الربط', 'Counter name': 'اسم الشباك', 'Arabic name': 'الاسم بالعربية',
  'How busy the clinic is today, this week and this month.': 'مدى ازدحام العيادة اليوم وهذا الأسبوع وهذا الشهر.', 'Messages that scroll across the top of the TV, for example closing times.': 'رسائل تتحرك أعلى الشاشة، مثل أوقات الإغلاق.',
  'No messages yet': 'لا توجد رسائل بعد', 'Type a message above and press Add. It appears on the TV straight away.': 'اكتب رسالة في الأعلى واضغط إضافة، فتظهر على الشاشة فوراً.',
  'What patients can choose on the kiosk, and the steps each visit goes through. The letter is printed on the ticket.': 'ما يختاره المرضى من جهاز التذاكر، ومراحل كل زيارة. الحرف يُطبع على التذكرة.',
  'Your rooms and desks. Choose which steps each one handles; nothing selected means all.': 'غرفك ومكاتبك. اختر المراحل التي تخدمها كل غرفة؛ عدم الاختيار يعني الكل.', 'A label for this location. All branches share one queue.': 'اسم لهذا الموقع. كل الفروع تشترك في طابور واحد.',
  'For developers: send queue events to another system. Patient names are never sent. Leave empty if unsure.': 'للمطورين: إرسال أحداث الطابور إلى نظام آخر. لا تُرسل أسماء المرضى. اتركه فارغاً إن لم تكن متأكداً.', 'Everything that happened, newest first.': 'كل ما حدث، الأحدث أولاً.',
  'When staff joined and left their rooms.': 'متى انضم الموظفون إلى غرفهم وغادروها.', 'Who can sign in and what they can do.': 'من يمكنه الدخول وما يمكنه فعله.', 'Language, colors and your logo.': 'اللغة والألوان والشعار.', 'What patients hear when their number is called.': 'ما يسمعه المرضى عند نداء أرقامهم.',
  'How the TV in the waiting room looks.': 'شكل شاشة غرفة الانتظار.', 'Things the system does by itself.': 'ما يقوم به النظام تلقائياً.', 'Pictures or videos that take turns with the queue on the TV.': 'صور أو مقاطع تتناوب مع الطابور على الشاشة.', 'Rarely needed. Ask before changing these.': 'نادراً ما تُستخدم. اسأل قبل تغييرها.',
  'Open or close this counter': 'فتح أو إغلاق هذا الشباك', 'Steps done here': 'المراحل المنجزة هنا', '(all)': '(الكل)', 'What each room handles is set under Clinic Setup, Counters.': 'تُحدَّد مهام كل غرفة من «إعداد العيادة» ثم «الشبابيك».',
  'New patients go straight to the first free room.': 'يذهب المرضى الجدد مباشرة إلى أول غرفة متاحة.', 'A row of rooms along the bottom of the TV.': 'صف من الغرف أسفل الشاشة.',
  'Staff': 'الموظفون', 'TV': 'الشاشة', 'Everything, including settings.': 'كل شيء، بما فيه الإعدادات.', 'Call and move patients.': 'نداء المرضى ونقلهم.', 'Shows the queue. Cannot change anything.': 'تعرض الطابور دون تغيير أي شيء.', 'Takes tickets. Sees no names.': 'يصدر التذاكر ولا يرى الأسماء.',
  'Stays signed in': 'مدة الدخول', '12 hours': '12 ساعة', 'Until signed out': 'حتى تسجيل الخروج', 'To change a password, change its value on the server (Render, Environment). Everyone using the old one is signed out.': 'لتغيير كلمة مرور، غيّر قيمتها على الخادم (Render ثم Environment). يُسجَّل خروج كل من يستخدم القديمة.',
  'Nothing has happened yet': 'لم يحدث شيء بعد', 'No shifts yet': 'لا توجد مناوبات بعد', 'A shift starts when a staff member joins a room.': 'تبدأ المناوبة عند انضمام موظف إلى غرفة.',

  // Activity log
  'Ticket taken': 'أُخذت تذكرة', 'Patient called': 'نداء مريض', 'Called again': 'إعادة نداء', 'Put on hold': 'تعليق', 'Back from hold': 'عودة من التعليق', 'Brought back': 'إعادة إلى الانتظار', 'Visit type changed': 'تغيير نوع الزيارة', 'Moved to another room': 'نقل إلى غرفة أخرى',
  'Finished': 'انتهى', 'Joined a room': 'انضم إلى غرفة', 'Left a room': 'غادر غرفة', 'Closed after inactivity': 'أُغلق لعدم النشاط', 'Counter renamed': 'تغيير اسم شباك', 'Counter added': 'إضافة شباك', 'Counter deleted': 'حذف شباك', 'Message added': 'إضافة رسالة', 'Message removed': 'حذف رسالة',
  'Visit type deleted': 'حذف نوع زيارة', 'Branch changed': 'تغيير الفرع', 'Branch deleted': 'حذف فرع', 'Connection deleted': 'حذف ربط', 'Settings changed': 'تغيير الإعدادات', 'Queue cleared': 'مسح الطابور', 'Daily reset': 'إعادة تعيين يومية', 'List downloaded': 'تنزيل القائمة', 'Sent to {name}': 'إرسال إلى {name}', 'License activated': 'تفعيل الترخيص', 'License removed': 'إزالة الترخيص',

  // Messages from the server
  'Wrong password': 'كلمة المرور غير صحيحة', 'Too many attempts. Try again in 15 minutes.': 'محاولات كثيرة. حاول بعد 15 دقيقة.',
  'Cannot reach the server': 'تعذر الاتصال بالخادم', 'Sign in failed': 'تعذر تسجيل الدخول', 'Not allowed. Please sign in.': 'غير مسموح. يرجى تسجيل الدخول.',
  'rate limited': 'طلبات كثيرة. انتظر دقيقة ثم حاول مجدداً.', 'Too many requests, slow down.': 'طلبات كثيرة. انتظر قليلاً.', 'queue is full': 'الطابور ممتلئ',
  'unknown category': 'نوع زيارة غير معروف', 'patients are still in this category': 'ما زال هناك مرضى في هذا النوع من الزيارات', 'server error': 'حدث خطأ في الخادم', 'Busy. Try again in a moment.': 'الخادم مشغول. حاول بعد لحظات.', 'Server is restarting.': 'يتم إعادة تشغيل الخادم.',
  'the last counter cannot be deleted': 'لا يمكن حذف الشباك الأخير', 'the last category cannot be deleted': 'لا يمكن حذف نوع الزيارة الأخير',
  'Webhook must be a public https:// address': 'يجب أن يكون العنوان https:// عاماً',

  // Sign-in and navigation
  '← Back': 'رجوع', 'Back': 'رجوع', 'Home': 'الرئيسية', 'Sign In': 'تسجيل الدخول', 'Sign Out': 'تسجيل الخروج',
  'Password': 'كلمة المرور', 'Password…': 'كلمة المرور…', 'Continue': 'متابعة', 'Checking…': 'جارٍ التحقق…',
  'Staff Access': 'دخول الموظفين', 'Enter your password to continue': 'أدخل كلمة المرور للمتابعة',
  'This page needs the {role} password.': 'تحتاج هذه الصفحة إلى كلمة مرور {role}.',
  'admin': 'المدير', 'operator': 'الموظف', 'screen': 'الشاشة', 'kiosk': 'جهاز التذاكر',
  'Display Screen': 'شاشة العرض', 'Sign in this screen once with the screen (or staff) password': 'سجّل دخول هذه الشاشة مرة واحدة بكلمة مرور الشاشة أو الموظفين',
  'Kiosk': 'جهاز التذاكر', 'Sign in this kiosk once with the kiosk password': 'سجّل دخول هذا الجهاز مرة واحدة بكلمة مرور جهاز التذاكر',
  'Enter your password.': 'أدخل كلمة المرور.',
  'Unlock Admin': 'دخول المدير', 'Admin Access': 'دخول المدير', 'Admin': 'الإدارة', 'Login': 'دخول', 'Admin password…': 'كلمة مرور المدير…',
  'Enter the admin password to access settings, analytics, and management tools.': 'أدخل كلمة مرور المدير للوصول إلى الإعدادات والتحليلات وأدوات الإدارة.',
  'That is not the admin password': 'هذه ليست كلمة مرور المدير', 'Logged in as Admin': 'تم الدخول كمدير', 'Saved': 'تم الحفظ', 'Not joined': 'غير منضم',
  'Cancel': 'إلغاء', 'OK': 'حسناً', 'Save': 'حفظ', 'Add': 'إضافة', 'Delete': 'حذف', 'Reset': 'إعادة تعيين', 'Refresh': 'تحديث',
  'Queue System': 'نظام الطوابير', 'Operations': 'العمليات', 'Pages': 'الصفحات', 'Configuration': 'الإعداد', 'System': 'النظام',
  'Operate Counter': 'تشغيل الشباك', 'Dashboard': 'لوحة المتابعة', 'Full overview and controls': 'نظرة عامة وتحكم كامل',
  'Display': 'شاشة العرض', 'Live Display': 'شاشة العرض', 'Customer Kiosk': 'جهاز التذاكر', 'Track': 'التتبع', 'Track Position': 'تتبع الدور',
  'counters open': 'شبابيك مفتوحة', 'Now Serving': 'الآن في الخدمة', 'Counters': 'الشبابيك', 'Queue': 'الطابور', 'Analytics': 'التحليلات',
  'Announcements': 'الإعلانات', 'Categories': 'الخدمات', 'Audit Log': 'سجل العمليات', 'Activity Log': 'سجل النشاط', 'Settings': 'الإعدادات',
  'Service Categories': 'أنواع الزيارات', 'Branches': 'الفروع', 'Webhooks': 'الإشعارات الخارجية', 'Shifts': 'المناوبات', 'Access Control': 'التحكم بالدخول',
  'Services': 'الزيارات', 'Log': 'السجل', 'Passwords': 'كلمات المرور', 'Sound': 'الصوت', 'Signage': 'الشرائح',

  // Operator
  'Select Counter': 'اختر الشباك', 'Choose your counter and enter your name': 'اختر شباكك وأدخل اسمك', '+ Add Counter': '+ إضافة شباك',
  'Your name…': 'اسمك…', 'Join': 'انضمام', 'Rename counter': 'إعادة تسمية الشباك', 'Leave Counter': 'مغادرة الشباك',
  'Counter Open': 'الشباك مفتوح', 'Counter Closed': 'الشباك مغلق', 'open': 'مفتوح', 'closed': 'مغلق', 'unassigned': 'غير مخصص',
  'Serving': 'قيد الخدمة', 'Waiting': 'في الانتظار', 'Served': 'تمت خدمتهم', 'Skipped': 'تم تخطيهم', 'Issued': 'صدرت',
  'Stage {i}/{n}: {name}': 'المرحلة {i}/{n}: {name}', 'Stage: {name}': 'المرحلة: {name}',
  'Call Next': 'نداء التالي', 'Recall': 'إعادة النداء', 'Send To…': 'إرسال إلى…', 'Complete': 'إنهاء', 'Skip': 'تخطي', 'Hold': 'تعليق',
  'Next': 'التالي', 'Done': 'تم', 'Transfer': 'تحويل', 'Resume': 'استئناف', 'Route patient to:': 'توجيه المريض إلى:', 'again': 'مرة أخرى',
  '✓ Finish (patient done)': '✓ إنهاء (انتهى المريض)', 'Patient name (optional)': 'اسم المريض (اختياري)', 'Name saved': 'تم حفظ الاسم',
  'On Hold ({n})': 'معلّق ({n})', 'Waiting ({n})': 'في الانتظار ({n})', 'Upcoming ({n})': 'القادمون ({n})', 'No one waiting': 'لا أحد في الانتظار',
  'History': 'السجل', 'No history yet': 'لا يوجد سجل بعد', 'Bring back to waiting queue': 'إعادة إلى قائمة الانتظار',
  'Call {n} to {counter}': 'نداء {n} إلى {counter}', 'Join a counter to call a patient': 'انضم إلى شباك لنداء المرضى', '<1m': 'أقل من دقيقة',
  '{n}m': '{n} د', '{h}h {m}m': '{h} س {m} د',
  'Nothing to do': 'لا يوجد ما يمكن فعله',
  "No waiting patient matches this counter's stages, and no patient is being served. Click a patient in the Waiting list to call them directly.": 'لا يوجد مريض في الانتظار لمراحل هذا الشباك، ولا مريض قيد الخدمة. اضغط على مريض في قائمة الانتظار لندائه مباشرة.',
  'Call this patient?': 'نداء هذا المريض؟', 'Call next patient?': 'نداء المريض التالي؟', 'Finish with this patient?': 'إنهاء خدمة هذا المريض؟',
  'Send to {name}?': 'إرسال إلى {name}؟', 'Send to {name}': 'إرسال إلى {name}', 'Call': 'نداء', 'Finish': 'إنهاء', 'Patient: {name}': 'المريض: {name}',
  'Current patient {n} → {stage}': 'المريض الحالي {n} ← {stage}', 'Current patient {n} will be marked done': 'سيتم إنهاء خدمة المريض الحالي {n}',
  'Transfer {n}': 'تحويل {n}', 'Send to another room (emergency, switch operator):': 'إرسال إلى غرفة أخرى (طارئ أو تبديل موظف):',
  'Or change visit type (different workflow):': 'أو تغيير نوع الزيارة (مسار مختلف):', 'Note for {n}': 'ملاحظة على {n}', 'e.g. Customer stepped out…': 'مثال: خرج المريض قليلاً…',
  'Recently Served': 'تمت خدمتهم مؤخراً',

  // Analytics
  'Avg Wait': 'متوسط الانتظار', 'Avg Service': 'متوسط الخدمة', 'Peak Hours': 'ساعات الذروة', 'By Category': 'حسب نوع الزيارة', 'Weekly Trend': 'الاتجاه الأسبوعي',
  'Busiest Day of Week': 'أكثر أيام الأسبوع ازدحاماً', 'Operator Performance': 'أداء الموظفين', 'Service Time by Category': 'وقت الخدمة حسب نوع الزيارة',
  'Monthly Trend (30 days)': 'الاتجاه الشهري (30 يوماً)', 'Wait Time Distribution': 'توزيع وقت الانتظار', 'Export CSV': 'تصدير CSV',
  'Print Report / PDF': 'طباعة التقرير / PDF', 'Queue Report': 'تقرير الطابور', 'Loading analytics…': 'جارٍ تحميل التحليلات…',

  // Announcements, categories, audit
  'Type announcement…': 'اكتب الإعلان…', 'No announcements. Add one to show on the display screen.': 'لا توجد إعلانات. أضف إعلاناً ليظهر على شاشة العرض.',
  'Steps of this visit, in order': 'مراحل هذه الزيارة بالترتيب', '+ Add step': '+ إضافة مرحلة', 'New step': 'مرحلة جديدة', 'Add a visit type': 'إضافة نوع زيارة',
  'Visit type name': 'اسم نوع الزيارة', 'Ticket prefix': 'رمز التذكرة', 'Color': 'اللون', 'Step name': 'اسم المرحلة',
  'Active': 'نشط', 'Switch': 'تبديل', 'Branch name': 'اسم الفرع', 'Webhook address': 'عنوان الإشعار',
  'POST notifications to public https:// addresses on queue events. Patient names are never sent.': 'إرسال إشعارات إلى عناوين https:// عامة عند أحداث الطابور. لا تُرسل أسماء المرضى أبداً.',
  'No activity logged yet': 'لا يوجد نشاط مسجل بعد', 'Shift History': 'سجل المناوبات', 'No shifts recorded': 'لا توجد مناوبات مسجلة', 'In: {time}': 'دخول: {time}', ' — Out: {time}': ' — خروج: {time}', ' (active)': ' (نشط)',
  'Passwords are set on the server as': 'تُضبط كلمات المرور على الخادم بالأسماء', 'and': 'و', '. Changing one signs out everyone who used it.': '. تغيير أي منها يسجّل خروج كل من استخدمها.',

  // Settings
  'Appearance': 'المظهر', 'Theme': 'السمة', 'Light': 'فاتح', 'Dark': 'داكن', 'Interface Language': 'لغة الواجهة', 'Accent Color': 'اللون الأساسي', 'Custom': 'مخصص',
  'Logo URL': 'رابط الشعار', 'Background Animation': 'حركة الخلفية', 'none': 'بدون', 'particles': 'جزيئات', 'waves': 'أمواج', 'gradient': 'تدرج', 'aurora': 'شفق',
  'Sound & Voice': 'الصوت والنداء', 'Voice': 'الصوت', 'Google natural voice': 'صوت Google الطبيعي', 'Basic voice': 'الصوت الأساسي',
  'The natural voice needs GEMINI_API_KEY on the server. Until then the basic voice is used.': 'يحتاج الصوت الطبيعي إلى GEMINI_API_KEY على الخادم. حتى ذلك الحين يُستخدم الصوت الأساسي.',
  'The natural voice is not working': 'الصوت الطبيعي لا يعمل', 'The basic voice is being used instead.': 'يُستخدم الصوت الأساسي بدلاً منه.',
  'Speaker': 'المتحدث', '(choose one, then press Test Voice)': '(اختر متحدثاً ثم اضغط اختبار الصوت)', 'Female': 'أنثى', 'Male': 'ذكر',
  'Recorded today: {used}. Every number and room is recorded once and reused, so calling again is free.': 'سُجّل اليوم: {used}. يُسجَّل كل رقم وغرفة مرة واحدة ويُعاد استخدامه، فإعادة النداء مجانية.',
  'Sound Theme': 'نغمة التنبيه', '(click to preview)': '(اضغط للمعاينة)', 'Volume': 'مستوى الصوت',
  'Voice Languages': 'لغات النداء', 'Announcement Text': 'نص النداء', 'Test Voice': 'اختبار الصوت', 'Type custom text to test…': 'اكتب نصاً للاختبار…',
  'Customize what the voice says for "Call Next" and "Recall". Available placeholders:': 'خصّص نص النداء لـ «نداء التالي» و«إعادة النداء». الرموز المتاحة:',
  'ticket number,': 'رقم التذكرة،', 'counter name,': 'اسم الشباك،', 'visit type. Leave blank to use the default.': 'نوع الزيارة. اتركه فارغاً لاستخدام النص الافتراضي.',
  'Layout': 'التصميم', 'Floor Map': 'خريطة الطابق', 'Shown': 'ظاهرة', 'Hidden': 'مخفية', 'Smart Routing': 'التوجيه الذكي', 'Enabled': 'مفعّل', 'Disabled': 'معطّل',
  'Automation': 'التشغيل الآلي', 'Idle Timeout': 'مهلة الخمول', 'Auto-close counter after inactivity (0 = off)': 'إغلاق الشباك تلقائياً عند عدم النشاط (0 = معطّل)', 'min': 'دقيقة',
  'Counter Categories': 'أنواع زيارات الشباك', 'This counter serves (empty = all)': 'يخدم هذا الشباك (فارغ = الكل)', 'Stage Assignment': 'مراحل الشباك', 'All stages': 'كل المراحل',
  'Pick which stages this counter handles (empty = all stages). Click multiple to handle several at once.': 'اختر المراحل التي يخدمها هذا الشباك (فارغ = الكل). يمكن اختيار أكثر من مرحلة.',
  'Join a counter first to choose what it handles.': 'انضم إلى شباك أولاً لاختيار ما يخدمه.',
  'Digital Signage': 'الشرائح الإعلانية', 'Slides': 'الشرائح', 'Add image/video URLs to rotate on display': 'أضف روابط صور أو فيديو لعرضها على الشاشة', 'Slide Interval': 'مدة الشريحة', 'seconds': 'ثانية',
  'Advanced': 'متقدم', 'Custom CSS': 'تنسيق CSS مخصص', 'Inject custom styles across all pages': 'تطبيق تنسيق مخصص على كل الصفحات',

  // Confirmations
  'Reset Queue': 'إعادة تعيين الطابور', 'Clears all tickets and starts numbering from 1. Daily totals are kept.': 'يمسح كل التذاكر ويبدأ الترقيم من 1. تبقى المجاميع اليومية محفوظة.',
  'Reset the queue?': 'إعادة تعيين الطابور؟', 'All {n} tickets will be cleared, including patients still waiting. This cannot be undone.': 'سيتم مسح {n} تذكرة، بما فيها المرضى المنتظرون. لا يمكن التراجع.',
  'Delete “{name}”?': 'حذف «{name}»؟', 'This cannot be undone.': 'لا يمكن التراجع عن هذا الإجراء.',
  'A patient being served here will go back to waiting.': 'إذا كان هناك مريض قيد الخدمة هنا فسيعود إلى الانتظار.',
  'Patients in later stages will move to a different step.': 'سيتغير موضع المرضى الموجودين في المراحل التالية.',

  // Display layouts
  'Classic': 'كلاسيكي', 'Counter grid': 'شبكة الشبابيك', 'Minimal': 'بسيط', 'Single number': 'رقم واحد', 'List': 'قائمة', 'Split queue': 'طابور مقسّم',
  'Spotlight': 'تركيز', 'Hero + sidebar': 'رقم كبير وقائمة جانبية', 'Board': 'لوحة', 'Airport style': 'نمط المطار', 'News': 'أخبار', 'TV channel': 'قناة تلفزيونية',

  // Display
  'Click to enable sound': 'اضغط لتفعيل الصوت',
  'Browsers block audio until you interact with the page. Click anywhere to start hearing chime and voice announcements.': 'تمنع المتصفحات الصوت حتى تتفاعل مع الصفحة. اضغط في أي مكان لسماع التنبيه والنداء.',
  'Also Serving': 'قيد الخدمة أيضاً', 'Queue is empty': 'لا أحد في الطابور', 'NUMBER': 'الرقم', 'SERVICE': 'الخدمة', 'COUNTER': 'الشباك', 'STATUS': 'الحالة', 'NOW': 'الآن', 'WAIT': 'انتظار',
  'LIVE': 'مباشر', 'Category': 'الخدمة', 'Counter': 'الشباك', 'Wait': 'الانتظار', 'Status': 'الحالة', 'SERVING': 'قيد الخدمة', 'WAITING': 'انتظار',
  'Waiting: {n}': 'في الانتظار: {n}', 'Served: {n}': 'تمت خدمتهم: {n}', 'Counters: {n}': 'الشبابيك: {n}', 'Please go to': 'تفضل إلى', 'Fullscreen': 'ملء الشاشة',
}
