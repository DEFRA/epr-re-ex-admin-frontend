# About the ORS ID changes list

The list holds every change to an overseas reprocessing site (ORS) ID in the registration service. Each change either gives a copy of a site the ORS ID the site has in 2026, which is the one operators use in their summary logs, or moves a copy off an ORS ID that a different site holds in 2026.

## What a row is

The registration service keeps a separate copy of a site on every application that names it, so one site can have a copy on each year's application. Each row is one of those copies whose ORS ID changes. A site can therefore appear on several rows.

## The columns

| Column                | What it holds                                                                                                            | When it is blank                                                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Registration number   | The registration the site is listed under.                                                                               | Never.                                                                                                                                                                               |
| Accreditation number  | The accreditation that registration holds in the application's year.                                                     | The registration service records no granted accreditation number for that registration in that year.                                                                                 |
| Registration material | The packaging material of the registration.                                                                              | The registration service holds none.                                                                                                                                                 |
| Application year      | The year of the application this copy of the site is on.                                                                 | Never.                                                                                                                                                                               |
| Application reference | The reference of that application.                                                                                       | The registration service holds no reference for it.                                                                                                                                  |
| Site ID               | The registration service's identifier for this copy of the site. It tells two copies apart when the other columns match. | Never.                                                                                                                                                                               |
| Current ORS ID        | The ORS ID this copy has in the registration service today.                                                              | This copy has no ORS ID.                                                                                                                                                             |
| New ORS ID            | The ORS ID this copy will have, which is the site's 2026 ORS ID.                                                         | A different site in the same registration holds this copy's current ORS ID in 2026, so this copy gives it up. The registration service then gives this copy a new ORS ID of its own. |
| Application created   | The date and time the application was created, in UTC.                                                                   | The application was created before the registration service started recording that.                                                                                                  |
| In period             | Yes where the application was created before 08:38 UTC on 1 September 2026, or has no creation date. No otherwise.       | Never.                                                                                                                                                                               |
| Operator name         | The operator that holds the registration.                                                                                | Never.                                                                                                                                                                               |
| Site name             | The site's name as this copy records it.                                                                                 | This copy records no name.                                                                                                                                                           |
| Site country          | The site's country as this copy records it.                                                                              | This copy records no country.                                                                                                                                                        |
| Site address          | The site's address as this copy records it.                                                                              | This copy records no address.                                                                                                                                                        |

Copies of one site can differ in their name, country and address.

## Rows that depend on each other

A row with a blank New ORS ID gives up its Current ORS ID to a different site in the same registration. Where a copy of that site does not hold the ORS ID yet, another row gives it that ORS ID as its New ORS ID. The two rows depend on each other.

A registration's changes are applied together. The registration service refuses all of them if two sites in the registration would share an ORS ID.

## What "In period" means

The registration service gave copies wrong ORS IDs when it copied an application's sites, until a fix reached production at 08:38 UTC on 1 September 2026. A copy on an application created before then is the most likely to carry a wrong ORS ID, so the list marks it Yes. A change marked No is unsure.

The column only marks rows. It does not leave any change out of the list.

## Examples

Every value in these examples is made up to illustrate a type of change. None comes from the list. Each example shows only the columns that matter to it.

### A copy given back its 2026 ORS ID

Harbour Plastics has ORS ID 004 in 2026. Its copy on the 2026 application has 009, so the change gives it 004.

| Registration number | Application year | Site ID | Current ORS ID | New ORS ID | Application created      | In period | Site name        |
| ------------------- | ---------------- | ------- | -------------- | ---------- | ------------------------ | --------- | ---------------- |
| R26EX0000010001PL   | 2026             | 101     | 009            | 004        | 2026-03-10T11:20:00.000Z | Yes       | Harbour Plastics |

### A copy that gives up an ORS ID, beside the row that takes it

North Quay Recycling has ORS ID 001 in 2026, but its copy has 003. A copy of Lakeside Fibre in the same registration has 001, and Lakeside Fibre has no ORS ID in 2026. Lakeside Fibre's copy gives up 001, so its New ORS ID is blank, and North Quay Recycling's copy takes 001. Neither change can be applied without the other, because the two copies would then share 001.

| Registration number | Application year | Site ID | Current ORS ID | New ORS ID | Application created | In period | Site name            |
| ------------------- | ---------------- | ------- | -------------- | ---------- | ------------------- | --------- | -------------------- |
| R26EX0000020001FB   | 2026             | 201     | 001            |            |                     | Yes       | Lakeside Fibre       |
| R26EX0000020001FB   | 2026             | 202     | 003            | 001        |                     | Yes       | North Quay Recycling |

Neither application has a creation date, so both rows are in period.

### Two sites in one registration that swap ORS IDs

Eastgate Metals has ORS ID 002 in 2026 and Westgate Metals has 001, but their copies hold each other's. Each change needs the other, because either one alone would give both copies the same ORS ID.

| Registration number | Application year | Site ID | Current ORS ID | New ORS ID | Application created      | In period | Site name       |
| ------------------- | ---------------- | ------- | -------------- | ---------- | ------------------------ | --------- | --------------- |
| R26EX0000030001AL   | 2026             | 301     | 001            | 002        | 2026-05-04T08:00:00.000Z | Yes       | Eastgate Metals |
| R26EX0000030001AL   | 2026             | 302     | 002            | 001        | 2026-05-04T08:00:00.000Z | Yes       | Westgate Metals |

### One site with copies on more than one year's application

Riverside Glass has ORS ID 005 in 2026. It has a copy on the 2026 application and a copy on the 2027 application, and both have 007, so each copy is a row. The 2027 application was created after the fix, so its row is marked No.

| Registration number | Application year | Site ID | Current ORS ID | New ORS ID | Application created      | In period | Site name       |
| ------------------- | ---------------- | ------- | -------------- | ---------- | ------------------------ | --------- | --------------- |
| R26EX0000040001GL   | 2026             | 401     | 007            | 005        | 2026-02-03T09:45:00.000Z | Yes       | Riverside Glass |
| R26EX0000040001GL   | 2027             | 402     | 007            | 005        | 2026-10-20T14:30:00.000Z | No        | Riverside Glass |

A copy that already has its site's 2026 ORS ID has no row.
