# Family Health Vault

A free web app for keeping your family's health records in one place: prescriptions, lab reports, scans, hospital bills, hospital visits, vaccinations, insurance policies, and each person's blood group, allergies and medicines.

- **Prescriptions on every record.** Add the medicines the doctor wrote: when to take them (morning, afternoon, night or only when needed), before or after food, and for how long. Each person's latest prescription shows on their health card.
- **Specialities.** Tag records as Dental, Ortho, Diabetes, Heart and BP, Eye, ENT, Children, Women's health and more. Tap a chip to filter, or just search for everyday words like "teeth", "orthopedic", "diabetic" or "sugar".

Everything is saved in the user's **own Google Drive**. There is no server and no database, and the app's owner can't see anyone's data.

## What's in this folder

| File | What it does |
|---|---|
| `index.html` | The page itself |
| `style.css` | How it looks (light and dark mode, phone and computer) |
| `app.js` | Everything the app does |
| `config.js` | Your settings. **You paste your Google client ID here.** |
| `privacy.html` | Privacy policy (Google requires this for public apps). **Replace [YOUR NAME] and [YOUR EMAIL].** |
| `terms.html` | Terms of use. **Replace [YOUR EMAIL].** |

## Try it first

Open `index.html` in a browser and tap **Try it with sample data**. Everything works except saving.

---

## Step 1: Put the app on GitHub Pages

1. Sign in to [github.com](https://github.com) and create a new **public** repository, for example `family-health-vault`.
2. In the repository, click **Add file → Upload files**, drag in the four files above, and click **Commit changes**.
3. Go to **Settings → Pages**. Under "Build and deployment", set Source to **Deploy from a branch**, Branch to **main** and folder to **/ (root)**, then click **Save**.
4. After a minute or two your site will be live at:
   `https://YOUR-GITHUB-USERNAME.github.io/family-health-vault/`

Sign-in won't work yet. That's the next step.

## Step 2: Set up Google sign-in (free)

This tells Google your app is allowed to save files in people's Drive. Google sometimes renames menu items, so the labels may differ slightly.

1. Go to [console.cloud.google.com](https://console.cloud.google.com) and create a new project (for example "Family Health Vault").
2. **Turn on the Drive API:** open **APIs & Services → Library**, search for **Google Drive API**, and click **Enable**.
3. **Describe your app:** open **Google Auth Platform** (also called "OAuth consent screen") and click **Get started**.
   - App name: Family Health Vault
   - Support email: your email
   - Audience: **External**
   - Contact email: your email
4. **Choose the permission:** go to **Data Access → Add or remove scopes** and add only:
   `https://www.googleapis.com/auth/drive.file`
   This lets the app see **only the files it creates**, never the rest of someone's Drive.
5. **Add testers:** go to **Audience → Test users** and add your own Gmail address, plus any family members who will try it.
6. **Create the client ID:** go to **Clients → Create client**.
   - Application type: **Web application**
   - Under **Authorized JavaScript origins**, add:
     - `https://YOUR-GITHUB-USERNAME.github.io` (no slash or folder name at the end)
     - `http://localhost:8000` (for testing on your own computer)
   - Click **Create** and copy the **Client ID**. It ends in `.apps.googleusercontent.com`.
7. Open `config.js`, replace `PASTE_YOUR_CLIENT_ID.apps.googleusercontent.com` with your client ID, and upload the changed file to GitHub.

The client ID isn't a secret, so it's fine for it to be in a public repository.

## Step 3: Use it

Open your GitHub Pages link, tap **Sign in with Google**, and allow access to Google Drive. Make sure the Drive permission box is ticked.

### Letting anyone use it (going public)

While your app is in **Testing** mode, only the test users you added can sign in (up to 100). To open it to everyone:

1. **Test with real Google Drive first.** Use it with a few family members for a week or so while it's still in Testing mode.
2. **Use your own domain (recommended).** Buy a domain (for example a `.in` or `.com`). In GitHub, go to **Settings → Pages → Custom domain**, follow GitHub's DNS instructions, then tick **Enforce HTTPS**. Hosting stays free. Google's reviewers sometimes reject `github.io` addresses because you can't prove you own `github.io`.
3. **Fill in `privacy.html` and `terms.html`.** Replace the placeholders with your name and email, then upload them.
4. **Verify your domain** in [Google Search Console](https://search.google.com/search-console). Use the *Domain* option and add the DNS record your domain provider gives you. Use the same Google account that owns your Cloud project.
5. **Update Google Cloud.**
   - **Clients:** add `https://your-domain` to Authorized JavaScript origins.
   - **Branding:** fill in the app name, support email, home page (`https://your-domain/`), privacy policy (`https://your-domain/privacy.html`), terms (`https://your-domain/terms.html`) and authorized domain. Then click **Verify branding**.
6. **Publish.** In **Audience**, click **Publish app**. `drive.file` is a non-sensitive permission, so there's no paid security review.

---

## Testing on your own computer

Google sign-in doesn't work when you double-click `index.html`. It needs a web address. In this folder, run:

```
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Where the data goes

After someone signs in, the app creates this in **their** Google Drive:

```
Family Health Vault/
├── health-data.json      ← people, records and policies (don't edit by hand)
├── Amma/                 ← one folder per person, with their photos and PDFs
│   └── 2026-10-28 Lab report - HbA1c (1).pdf
├── Appa/
└── Insurance/            ← policy documents and e-cards
```

The files have readable names, so they still make sense in Google Drive even without the app. People can move the main folder anywhere in their Drive and the app will still find it.

## Things to know about version 1

- **Signing in:** you sign in each time you open the app. Google's access lasts about an hour. After that, the app shows **Reconnect to Google** and you tap it to continue.
- **One device at a time:** if two phones edit at the same moment, the last save wins.
- **Sharing:** each Google account has its own separate records. Sharing records with a spouse or sibling is a good next feature.
- **Internet:** it needs an internet connection to save.
- **Language:** English only for now.

## Ideas for next versions

- Tamil and Hindi
- Medicine reminders
- Reading prescriptions and reports automatically from photos
- Sharing a person's records with another family member's Google account
- A one-page PDF health summary to print or show a doctor
