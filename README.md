# Volunteer Hub

SDU events and volunteering: students find events, apply for volunteer shifts and track their hours and Social GPA points.
Student project for CSS 225 Web Programming Fundamentals.

## Run it

Requires Node.js 22.13 or newer (the database uses the SQLite built into Node.js, so nothing has to be compiled).

```bash
cd backend
npm install
copy .env.example .env      # macOS/Linux: cp .env.example .env
```

Open `backend/.env` and replace `JWT_SECRET` with a random value:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Then:

```bash
npm run seed    # demo accounts and applications (once)
npm start       # http://localhost:3000
npm test        # API tests
```

The backend also serves the website, so open **http://localhost:3000** in the browser.

### Demo accounts (local development only)

| Role | Email | Password |
| --- | --- | --- |
| Student | student@sdu.edu.kz | Student12345 |
| Organizer | organizer@sdu.edu.kz | Organizer12345 |
| Admin | admin@sdu.edu.kz | Admin12345 |

## Project structure

```
frontend/              everything the browser loads (the only public folder)
├── index.html         events with search and filters, participant registration
├── events.html        event details, volunteer shifts, apply
├── profile.html       my applications, hours, points (login required)
├── manage.html        organizer & admin panel (events, shifts, review, attendance)
├── login.html         log in / create account
├── css/style.css
└── js/
    ├── api.js         apiFetch, buildApiError, session, shared helpers
    ├── main.js, event.js, profile.js, manage.js, login.js
backend/
├── server.js          starts the app
├── app.js             Express app: CORS, routes, static frontend, errors
├── config.js          settings from .env
├── db.js              SQLite tables, migration, indexes, seed
├── auth.cjs           validation and Argon2 password hashing
├── authRoutes.cjs     /auth/register, /auth/login, /auth/me
├── middleware/auth.js requireAuth (JWT), requireRole, ownership helper
├── routes/            events, registrations, applications, attendance, admin
├── scripts/seedDemo.js
└── tests/api.test.js
```

## API contract

| Method | Path | Access | Success |
| --- | --- | --- | --- |
| POST | /auth/register | public | 201 user |
| POST | /auth/login | public | 200 `{ access_token, token_type }` |
| GET | /auth/me | logged in | 200 user |
| GET | /events, /events/{id} | public | 200 (with live `places_left`) |
| POST, PATCH, DELETE | /events, /events/{id} | organizer of the event / admin | 201 / 200 / 204 |
| GET | /shifts?event_id= | public | 200 (with `places_left`) |
| POST | /registrations | logged in | 201 |
| GET | /me/registrations | logged in, own data only | 200 |
| DELETE | /registrations/{id} | owner or admin | 204 |
| GET | /registrations?event_id= | organizer of the event / admin | 200 |
| PATCH | /applications/{id}/review | organizer of the event / admin | 200 |
| POST | /applications/{id}/attendance | organizer of the event / admin | 200 |
| GET | /admin/dashboard | admin | 200 |

Errors: 401 not logged in or expired token, 403 no permission, 404 not found, 409 conflict (already applied, full), 422 invalid input.
