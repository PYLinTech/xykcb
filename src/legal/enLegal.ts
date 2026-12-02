import type { LegalDocSet } from './types';

export const EN_LEGAL_DOCS: LegalDocSet = {
  agreement: {
    key: 'agreement',
    title: 'Xiaoyu Schedule User Agreement',
    updatedAt: 'December 3, 2026',
    effectiveAt: 'December 3, 2026',
    entity: 'Chongqing Peiyulin Technology Co., Ltd.',
    summary:
      'Welcome to Xiaoyu Schedule (hereinafter "the App" or "the Service", covering Web, App, and Mini Program). Before you start using it, please carefully read and fully understand all terms of this User Agreement, especially the clauses on liability exemptions, limitations, and governing law. This version is translated from the Simplified Chinese original for reference only; in case of any discrepancy, the Simplified Chinese version shall prevail.',
    sections: [
      {
        heading: '1. Scope and Nature of Service',
        paragraphs: [
          '1. The App is a campus timetable management and utility tool provided by Chongqing Peiyulin Technology Co., Ltd., accessible via Web, App, and Mini Program.',
          '2. Core features include local offline timetable management, optional stateless proxy queries and schedule syncing with school academic portals (including basic enrollment/timetable data and on-demand queries for grades, exam schedules, social exam scores, textbooks, teaching progress, training plans, academic warnings, and idle classrooms), multi-account management, Couple Space, Shift Planner (including free-time QR code generation/scanning and local Excel export), custom appearance and wallpapers, as well as Android home-screen widgets and local class reminders.',
          '3. The App is an independent third-party tool and is not an official academic system or official client of any university. The accuracy, completeness, and availability of academic query results depend on the status and returned data of your school system. If any discrepancy arises, official notices and your university academic portal shall prevail.',
        ],
      },
      {
        heading: '2. Account Modes and Usage Security',
        paragraphs: [
          '1. Offline Local Accounts: You can create a local offline account without logging into any university portal to use timetable editing, Shift Planner, appearance customization, and other local features.',
          "2. Academic Account Access: When you choose to sign in to a university academic system to sync data, you must use your own legitimately held student ID, password, and required verification code. You must not impersonate others or access another person's academic information without authorization.",
          '3. The App does not require you to bind a phone number or register an independent platform account, nor does it provide online payment, commercial social networking, feed advertising, or e-commerce services.',
          '4. Safeguarding Credentials and Exports: Please properly safeguard your device, generated free-time QR codes, and exported Excel files (timetables, grades, or duty rosters). You assume any disclosure risk caused by device loss, lending your device, or sharing such files externally.',
        ],
      },
      {
        heading: '3. User Conduct Rules',
        paragraphs: [
          '1. When using the App and supporting interfaces, you agree to strictly comply with applicable laws and must not engage in any of the following:',
        ],
        bullets: [
          {
            text: 'Using the App APIs, Mini Program relay channels, or university portals to perform high-frequency automated scraping, malicious concurrent requests, bypassing rate limits or authentication checks, injection attacks, or any act that undermines service stability;',
          },
          {
            text: "Interfering with, launching denial-of-service attacks against, or conducting unauthorized probing of the App's official online services, relay servers, or other users;",
          },
          {
            text: 'Using the App to create, distribute, or share illegal, infringing, fraudulent, or unethical content.',
          },
        ],
      },
      {
        heading: '4. Local User Content and Data Ownership',
        paragraphs: [
          '1. Custom courses, term dates, display names, personal wallpapers, schedule watermarks, duty records, and exported documents you create or configure remain stored locally on your device or are exported/shared at your discretion. Chongqing Peiyulin Technology Co., Ltd. claims no ownership over such personal content and will not use it for commercial promotion or third-party licensing.',
          '2. For boundaries and safeguards on personal information processing, please also refer to the Xiaoyu Schedule Privacy Policy.',
          '3. Because the App follows a local-first architecture, we do not persistently back up your personal schedules or local account data in any cloud database. When you tap "Clear Cache" in-app, clear browser site data, uninstall the App, switch devices, or reinstall your OS, local accounts, custom courses, and duty history may be permanently erased and unrecoverable. Please export or back up important data locally in advance.',
        ],
      },
      {
        heading: '5. Intellectual Property and Open-Source Notice',
        paragraphs: [
          "1. Source code published in the App's open-source repositories is licensed under its declared open-source licenses (such as Apache-2.0 and MIT; the full list and license details are available under \"Me → About → Open Source Credits\" and the respective repositories). Your rights to read, study, modify, and redistribute that source code are governed by those open-source licenses.",
          '2. Trademarks, copyrights, and other legitimate rights in the names "Xiaoyu Schedule" (小雨课程表), "PYLinTech" (沛雨霖科技), related marks, app icons, official websites, backend and relay service endpoints, and non-open-source art or design assets belong to Chongqing Peiyulin Technology Co., Ltd. Without written permission, no person or organization may use them to impersonate official channels, commit fraud, or conduct misleading publicity.',
        ],
      },
      {
        heading: '6. Disclaimers and Service Changes',
        paragraphs: [
          '1. If partial functionality becomes temporarily unavailable or fails to parse due to university system maintenance, structural changes, temporary rate-limiting/blocking, campus network instability, or restrictions imposed by WeChat, browsers, or operating systems, we bear no liability for compensation, though we will make reasonable efforts to investigate and fix issues.',
          '2. Android class reminders and home-screen widgets depend on OS permissions, exact alarm scheduling, and battery-saving policies. We are not responsible for delayed or missed notifications caused by background freezing, screen-off restrictions, Do Not Disturb settings, or clock/time-zone errors. Do not rely solely on the App for exams or critical schedules.',
          '3. We are exempt from liability to the extent permitted by law for service limitations or interruptions caused by force majeure such as natural disasters, war, power outages, or backbone telecommunications failures.',
          '4. In compliance with laws and regulations, we reserve the right to optimize, adjust, or discontinue non-core online services as technology or operations evolve, and will provide notice within the App or on the official website.',
        ],
      },
      {
        heading: '7. Updates, Governing Law, Language, and Contact Us',
        paragraphs: [
          '1. Revisions to this Agreement will be announced in-app and take effect from the stated effective date. Continued use of the App constitutes your acknowledgment and acceptance of the latest Agreement.',
          "2. The formation, validity, interpretation, performance, and dispute resolution of this Agreement are governed by the laws of the Chinese mainland. If a dispute arises, both parties shall first seek an amicable resolution; if negotiation fails, either party may file a lawsuit with the competent People's Court where Chongqing Peiyulin Technology Co., Ltd. is registered.",
          '3. This English text is a translation of the Simplified Chinese version for reference only. In the event of any discrepancy or conflict in meaning, the Simplified Chinese version shall strictly prevail.',
          '4. For any questions, feedback, or suggestions regarding this Agreement, please contact us via the official WeChat service account "沛雨霖科技" (PYLinTech) or visit https://www.pylin.cn/xykcb.',
        ],
      },
    ],
    footer: '© 2025–2026 Chongqing Peiyulin Technology Co., Ltd. (PYLinTech)',
  },
  privacy: {
    key: 'privacy',
    title: 'Xiaoyu Schedule Privacy Policy',
    updatedAt: 'December 3, 2026',
    effectiveAt: 'December 3, 2026',
    entity: 'Chongqing Peiyulin Technology Co., Ltd.',
    summary:
      'Xiaoyu Schedule ("the App") is developed and operated by Chongqing Peiyulin Technology Co., Ltd. Guided by "local-first" and "minimum-necessary" principles, we do not persistently store your credentials or personal academic records in any official cloud database. This Policy details how Web, App, and Mini Program handle data and permissions. This English translation is for reference only; in case of any discrepancy, the Simplified Chinese version shall prevail.',
    sections: [
      {
        heading: '1. Information Collection and Offline Mode',
        paragraphs: ['1. Local Offline Mode (No Academic Account Required)'],
        bullets: [
          {
            text: 'You can create an offline local account without providing any student ID, password, or identity information to manually manage courses, term schedules, custom appearance, and Shift Planner. In this mode, all data remains exclusively on your local device and is never sent to our proxy server.',
          },
        ],
      },
      {
        heading: '2. Academic Portal Sign-In and On-Demand Queries (Stateless Proxy)',
        paragraphs: [
          '1. When you choose to use academic system syncing, the App collects the selected school, student ID, academic portal password, and any school-required captcha code you enter.',
          "2. Encrypted Transmission and Stateless Proxy: Before submitting credentials to the proxy endpoint, the client fetches the server's RSA public key and encrypts your credentials locally on-device using RSA-OAEP. Our proxy server acts strictly as a stateless forwarder during that request or brief login interaction to query your university portal on your behalf; it does not persist plaintext passwords, long-term login tokens, timetables, or grades in any database.",
          '3. Scope of On-Demand Queries: Upon connecting to your university portal, the App retrieves only the following data upon your explicit actions and returns it directly to your device:',
        ],
        bullets: [
          {
            lead: 'Sign-In and Profile Data: ',
            text: 'Name, student ID, college, major, class name, and current/available term list (for profile display and automatic timetable refresh);',
          },
          {
            lead: 'Timetable and Class Schedule: ',
            text: 'Course titles, instructors, classroom locations, week ranges, periods, and bell timings;',
          },
          {
            lead: 'Extended Academic Queries (requested only when you actively open those features): ',
            text: 'Course grades and GPA, exam schedules, social exam scores, textbooks, teaching progress, training plans, academic warnings, and idle classroom availability.',
          },
          {
            lead: 'Public Infrastructure Metadata Cache: ',
            text: 'To speed up public queries such as idle classrooms, the proxy may briefly cache non-personal school-level catalog metadata (such as campuses, teaching buildings, and room lists) in memory.',
          },
        ],
      },
      {
        heading: '3. Local Feature Data Processing',
        bullets: [
          {
            lead: 'Multi-Account and Couple Space: ',
            text: 'Added account profiles and Couple Space bindings are stored exclusively in local storage on your device for side-by-side or overlaid timetable viewing, and are never uploaded to cloud servers.',
          },
          {
            lead: 'Shift Planner and Free-Time QR Codes: ',
            text: 'Shift scheduling and Excel exports are computed entirely on your device. Generated QR codes encode only free/busy slot masks for the selected term and weeks plus your chosen display name—never course titles, classrooms, student IDs, real names, or passwords.',
          },
          {
            lead: 'Wallpapers, Custom Courses, and Watermarks: ',
            text: 'Selected wallpaper images, schedule watermark text, and custom courses are stored solely on your local device.',
          },
        ],
      },
      {
        heading: '4. Platform Permissions and Relay Channels',
        paragraphs: [
          'Each platform requests system permissions only on demand when you use the corresponding feature. Declining a permission affects only that specific feature and never prevents viewing local timetables:',
        ],
        bullets: [
          {
            lead: 'Android App Permissions: ',
            items: [
              '① Notifications (POST_NOTIFICATIONS): Used solely to deliver local class reminders or daily summaries when enabled by you;',
              '② Exact Alarms & Boot Rescheduling (SCHEDULE_EXACT_ALARM / RECEIVE_BOOT_COMPLETED): Used only to reschedule local class reminders after device reboot or time changes, never for background keep-alive or advertising;',
              '③ In-App Update Installation (REQUEST_INSTALL_PACKAGES): Used only when you confirm an update and after APK signature and version verification succeed to launch the system installer;',
              '④ External Storage Write (WRITE_EXTERNAL_STORAGE, Android 9 and below only): Used to save exported Excel or downloaded files on older Android versions (Android 10+ uses system pickers/MediaStore without requiring this permission);',
              '⑤ System File/Image Picker & Optional Camera: Invoked only when you choose wallpapers, scan/import Shift Planner QR codes, or save exported files.',
            ],
            note: 'Home-screen widgets read only app-private local snapshots and do not request calendar, location, contacts, or microphone permissions.',
          },
          {
            lead: 'WeChat Mini Program Permissions & Encrypted Relay: ',
            items: [
              '① Photo Album Write: Requested only when you tap to save QR posters or images;',
              '② File/Image Picker & Document Preview: Used to select local wallpaper images, import Shift Planner QR images, or open exported Excel files;',
              '③ On-Demand End-to-End Encrypted Relay (XiaoyuRepeater): Due to embedded web-view restrictions in WeChat Mini Programs, a temporary WebSocket relay is established on demand only when picking files/images or exporting files; payloads are end-to-end encrypted between the Mini Program host and web page using AES-GCM, forwarded solely in memory without decryption or disk persistence, and destroyed automatically after completion or idle timeout.',
            ],
          },
          {
            lead: 'Web / Desktop Client: ',
            text: 'Uses browser local storage (localStorage, IndexedDB) and offline caches to save preferences, timetables, offline fonts, and custom wallpapers; file pickers or camera permissions are requested only when you choose a file, export data, or scan a QR code.',
          },
        ],
      },
      {
        heading: '5. Third-Party SDKs, External Links, and Statutory Exceptions',
        paragraphs: [
          '1. No Third-Party Tracking or Push SDKs: No client of Xiaoyu Schedule integrates any third-party commercial push SDKs (such as Tencent, Xiaomi, Huawei, Honor, OPPO, VIVO, Meizu, or Google FCM), ad SDKs, or behavioral analytics SDKs. All Android reminders operate entirely through native system alarms and local notifications.',
          '2. External Links: When you open external links from the About page (such as official websites, ICP filing lookup, open-source repositories, or QQ groups), those third-party sites are governed by their own privacy policies; the App neither controls nor accesses your interactions there.',
          '3. In accordance with applicable laws and national standards, we may process necessary information without prior consent when required for national or public security, criminal investigation or judicial assistance, protection of vital legitimate interests in emergencies, information already made public by you or lawfully disclosed, or maintaining safe and stable service operations (such as fault troubleshooting and abuse defense).',
        ],
      },
      {
        heading: '6. Retention, Deletion, and Security Safeguards',
        paragraphs: [
          '1. Local Retention: Schedules, account preferences, custom wallpapers, and duty records remain on your device until deleted by you. In-memory public catalog caches and relay ciphertext channels on our server are purged automatically after short intervals or session termination.',
          '2. Security Measures: All network communications use HTTPS / TLS; academic login credentials are additionally encrypted with RSA-OAEP; Mini Program relay transfers use end-to-end AES-GCM; and the Android shell enforces strict origin validation on bridge calls, no mixed content in release builds, and signature + checksum verification for APK updates.',
          '3. Deleting Your Data: You can remove individual accounts under "Me → Accounts", selectively wipe cached schedules, fonts, wallpapers, custom courses, or duty data under "Me → Clear Cache", use "Revoke Consent" on this page, or clear site/app storage or uninstall the App.',
        ],
      },
      {
        heading: '7. Your Rights and Protection of Minors',
        paragraphs: [
          '1. Access, Correction, and Permission Withdrawal: You may view and edit local courses and account details directly in-app, and revoke notifications, album, camera, or file permissions anytime in OS or Mini Program settings without losing core offline timetable functionality.',
          '2. Sharing and Disclosure: We never sell, rent, or transfer your personal data to unrelated third parties. Except for forwarding user-initiated queries to your chosen university portal, we disclose data only when strictly required by law or competent authorities.',
          '3. Minors: This App is intended primarily for university students, faculty, and adult learners. Children under 14 should not use academic login features; minors aged 14 to 18 should read this Policy with a guardian and obtain guardian consent before use.',
        ],
      },
      {
        heading: '8. Policy Updates, Precedence, and Contact Us',
        paragraphs: [
          '1. When product capabilities, platform permissions, or applicable laws change, we will update this Privacy Policy and display the updated and effective dates in-app.',
          '2. This English text is a translation of the Simplified Chinese version for reference only. In the event of any discrepancy or ambiguity, the Simplified Chinese version shall prevail.',
          '3. If you have any questions, complaints, or suggestions regarding this Policy or your data security, please contact us via the official WeChat service account "沛雨霖科技" (PYLinTech) or visit https://www.pylin.cn/xykcb. We will review and respond within 15 working days.',
        ],
      },
    ],
    footer: '© 2025–2026 Chongqing Peiyulin Technology Co., Ltd. (PYLinTech)',
  },
};
