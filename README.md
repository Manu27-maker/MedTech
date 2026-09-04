# MedTech — Family Health Assistant 🏥

MedTech is an Android app that helps families manage everyone's health in one place — profiles, symptom guidance, vaccination tracking, checkup reminders, and one-tap emergency calling.

Built as a **WebView-based hybrid app**: a Kotlin shell hosts a single-page HTML/CSS/JS app, bridged to native Android features like notifications and phone dialing.

---

## ✨ Features

- **Family Profiles** — Add and manage family members with name, age, and relation
- **Symptom Checker** — Rule-based health guidance covering 30+ common symptoms and conditions (fever, headache, chest pain, etc.)
- **Vaccination Tracker** — Age-based auto-suggested vaccines, plus custom entries with optional timed reminders
- **Checkup Reminders** — Age-based checkup suggestions, plus custom reminders with notification scheduling
- **Emergency Call** — One-tap dial to an emergency number, configurable in Settings (defaults to 108)
- **Notifications** — Both instant and delayed reminders, scheduled reliably via WorkManager so they still fire even if the app is closed

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| Language | Kotlin |
| UI shell | `ComponentActivity` + `WebView` |
| App UI | Single-page HTML/CSS/JS (`app/src/main/assets/medtech.html`) |
| Data storage | `localStorage` (on-device, per app install) |
| Native bridge | `AndroidBridge` JavaScript interface |
| Scheduled notifications | `WorkManager` |
| Min SDK | 24 |
| Target SDK | 34 |

---

## 📱 How It Works

The app is a single Kotlin `Activity` that loads `medtech.html` from the assets folder into a `WebView`. All UI, navigation, and app logic live in JavaScript; Kotlin only handles things JavaScript can't do on its own:

- **Native notifications** — instant and scheduled (via `WorkManager`, so reminders survive the app being closed or killed)
- **Phone dialing** — intercepts `tel:` links and opens the Android dialer
- **Native dialogs** — JS `alert()`/`confirm()` calls are rendered as proper Android dialogs

```
JavaScript (medtech.html)
        │
        │  AndroidBridge.showNotification(title, message)
        │  AndroidBridge.scheduleNotification(title, body, delayMinutes)
        ▼
Kotlin (MainActivity.kt / WebAppInterface)
        │
        ▼
Android system (NotificationManager / WorkManager / Dialer)
```

---

## 📂 Project Structure

```
MedTech/
├── app/
│   ├── src/main/
│   │   ├── java/com/example/medtech/
│   │   │   └── MainActivity.kt      # WebView shell + AndroidBridge + notifications
│   │   └── assets/
│   │       └── medtech.html         # Full app UI, logic, and styling
│   └── build.gradle.kts
├── gradle/
├── build.gradle.kts
├── settings.gradle.kts
└── README.md
```

---

## 🚀 Getting Started

### Prerequisites
- Android Studio (latest stable)
- Android SDK 34
- A device or emulator running Android 7.0 (API 24) or higher

### Setup
1. Clone the repo
   ```bash
   git clone https://github.com/Manu27-maker/MedTech.git
   ```
2. Open the project in Android Studio
3. Let Gradle sync
4. Run on an emulator or physical device

No API keys or external services are required to run the app in its current form — all data is stored locally on-device.

---

## ⚠️ Medical Disclaimer

MedTech's Symptom Checker provides general health information only, based on simple rule-based logic. It is **not a substitute for professional medical advice, diagnosis, or treatment**. Always consult a qualified doctor for medical concerns. In an emergency, use the app's Emergency Call feature or contact local emergency services directly.

---

## 🗺️ Roadmap

- [ ] Data export/import (JSON backup)
- [ ] Firebase integration (Auth + Firestore)
- [ ] Online patient registration
- [ ] Doctor scheduling / appointment booking
- [ ] Digital health records
- [ ] Medicine inventory tracking
- [ ] Multi-language support
