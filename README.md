# Telyu Voice - Aspiration and Complaint Platform for Telkom University

Telyu Voice is a web-based aspiration and complaint management platform developed specifically for the academic community of Telkom University. The platform allows students to submit feedback, suggestions, and official complaints in a structured manner, supporting both text inputs and direct web-based audio recordings.

The application is built on Laravel 12 as the core backend framework, utilizing Vite and Tailwind CSS v4 to deliver a modern, high-performance user interface styled after the Telkom University design guidelines.

---

## Screenshots

Below are the primary user interfaces of the Telyu Voice application:

<p align="center">
  <img src="screenshots/welcome.png" width="45%" alt="Landing Page" style="margin: 5px; border-radius: 8px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
  <img src="screenshots/dashboard.png" width="45%" alt="Dashboard Feed" style="margin: 5px; border-radius: 8px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
</p>
<p align="center">
  <img src="screenshots/create.png" width="45%" alt="Submit Aspiration Form" style="margin: 5px; border-radius: 8px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
  <img src="screenshots/detail.png" width="45%" alt="Detailed Report & Comments" style="margin: 5px; border-radius: 8px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
</p>
<p align="center">
  <img src="screenshots/admin.png" width="60%" alt="Admin and Staff Console" style="margin: 5px; border-radius: 8px; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
</p>

---

## Key Features

- **Integrated Audio Recorder:** Allows users to record voice notes directly in the browser using the MediaRecorder API, serving as primary or supplemental evidence for complaints.
- **Anonymous Submission:** Provides an option for students to mask their identities on the public feed (admin and staff retain visibility for accountability).
- **Upvoting System:** Enables peer support for active complaints, allowing popular or urgent issues to surface to the top of the feed automatically.
- **Official Staff Responses:** Allows authenticated staff to publish highlighted responses marked with a distinct badge to distinguish them from standard student comments.
- **Staff & Admin Dashboard:** Provides administrative statistics and full workflow controls to track complaint lifecycles through pending, processing, and resolved states.
- **Responsive Layout & Page Transitions:** Responsive user interface featuring transition animations utilizing customized CSS cubic-bezier functions.

---

## Technology Stack

- **Backend Framework:** Laravel 12.x (requires PHP ^8.2)
- **Frontend Stack:** Tailwind CSS v4.0, Axios ^1.11, Vite ^7.0
- **Database Engine:** SQLite (default) / MySQL
- **Icon Assets:** Lucide Icons (CDN)
- **Web API:** MediaRecorder API (HTML5 Audio)

---

## Local Installation Guide

Follow these steps to deploy and test the project on a local environment using Laragon or any local PHP server:

### 1. Clone the Repository
Clone the repository to your local directory:
```bash
git clone https://github.com/USERNAME/REPOS_NAME.git
cd REPOS_NAME
```

### 2. Configure Environment Variables
Copy the default environment configuration:
```bash
copy .env.example .env
```

### 3. Install PHP Dependencies
Run Composer to pull packages defined in composer.json:
```bash
composer install
```

### 4. Generate Application Key
Generate the encryption key for the session and cookie security:
```bash
php artisan key:generate
```

### 5. Install Node Dependencies & Build Assets
Download frontend modules and build compiled CSS and JavaScript assets:
```bash
npm install
npm run build
```

### 6. Run Database Migrations and Seeders
Create the database tables and populate the database with mock records and simulation accounts:
```bash
php artisan migrate --seed
```

### 7. Create Symbolic Storage Link
Link the public storage directory to enable audio file serving:
```bash
php artisan storage:link
```

### 8. Start Local Server
Start Laravel's built-in server:
```bash
php artisan serve
```
Access the application at: **[http://127.0.0.1:8000](http://127.0.0.1:8000)**

---

## Simulated Test Accounts

Use the following seeded accounts to log in and evaluate the system's role-based authorization (the password for all accounts is `password`):

| Role | Email Address | Description |
|---|---|---|
| **Student 1** | `budi@student.telkomuniversity.ac.id` | Can create issues, submit upvotes, and comment. |
| **Student 2** | `siti@student.telkomuniversity.ac.id` | Can create issues, submit upvotes, and comment. |
| **Staff Member** | `staff@telyuvoice.test` | Can publish official responses with highlight styling. |
| **Administrator** | `admin@telyuvoice.test` | Full access to the Admin Dashboard and complaint status management. |

---

## License

This software is open-sourced and licensed under the [MIT License](LICENSE).
