# About the ORS ID changes list

The list aligns the overseas reprocessing site (ORS) IDs in the registration service with the ORS IDs operators used in 2026, which the re-ex service holds. It holds a change wherever the two differ. Each change either gives a site on an application the ORS ID operators used in 2026, or moves a site on an application off an ORS ID that operators used in 2026 for a different site.

## What a row is

The registration service records a site separately on each application that names it, so one site can appear on several rows. Each row is a site on an application whose ORS ID changes.

## The columns

| Column                | What it holds                                                                                                                                                             | When it is blank                                                                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Registration number   | The registration the site is listed under.                                                                                                                                | Never.                                                                                                                                                                                    |
| Accreditation number  | The accreditation that registration holds in the application's year.                                                                                                      | The registration service records no granted accreditation number for that registration in that year.                                                                                      |
| Registration material | The packaging material of the registration.                                                                                                                               | The registration service holds none.                                                                                                                                                      |
| Application year      | The year of the application the site is on.                                                                                                                               | Never.                                                                                                                                                                                    |
| Application reference | The reference of that application.                                                                                                                                        | The registration service holds no reference for it.                                                                                                                                       |
| Site ID               | The registration service's identifier for the site on this application. It tells two rows apart when the other columns match.                                             | Never.                                                                                                                                                                                    |
| Current ORS ID        | The ORS ID the site has on this application today.                                                                                                                        | The site has no ORS ID on this application.                                                                                                                                               |
| New ORS ID            | The ORS ID the site will have on this application, which is the ORS ID operators used for it in 2026.                                                                     | Operators used the current ORS ID in 2026 for a different site in the same registration, so this site gives it up. The registration service then gives this site a new ORS ID of its own. |
| Application created   | The date and time the application was created, in UTC.                                                                                                                    | The application was created before the registration service started recording that.                                                                                                       |
| Before fix            | Yes where the application was created before a fix to the registration service shipped, at 08:38 UTC on 1 September 2026, or where it has no creation date. No otherwise. | Never.                                                                                                                                                                                    |
| Operator name         | The operator that holds the registration.                                                                                                                                 | Never.                                                                                                                                                                                    |
| Site name             | The site's name as this application records it.                                                                                                                           | This application records no name for the site.                                                                                                                                            |
| Site country          | The site's country as this application records it.                                                                                                                        | This application records no country for the site.                                                                                                                                         |
| Site address          | The site's address as this application records it.                                                                                                                        | This application records no address for the site.                                                                                                                                         |

One site's name, country and address can differ from one application to another.

## Rows that depend on each other

A row with a blank New ORS ID gives up its Current ORS ID to a different site in the same registration. Where that site does not have the ORS ID on its application yet, another row gives it that ORS ID as its New ORS ID. The two rows depend on each other.

A registration's changes are applied together. The registration service refuses all of them if two sites in the registration would share an ORS ID.

## What "Before fix" means

Yes means the ORS ID needs correcting because of a bug in the registration service, which was fixed at 08:38 UTC on 1 September 2026. The application was created before then. An application with no creation date is also marked Yes. It was created before the registration service started recording that, which was before the fix.

No means it is not known why the ORS ID needs correcting. The application was created once the fix was in place, but the registration service and the re-ex service still differ on the ORS ID, so the change is on the list.

The column only marks rows. It does not leave any change out of the list.

## Examples

Every value in these examples is made up to illustrate a type of change. None comes from the list. Each example shows only the columns that matter to it.

### A site given the ORS ID operators used in 2026

Operators used ORS ID 004 for Harbour Plastics in 2026. On the 2027 application it has 009, so the change gives it 004.

| Registration number | Application year | Site ID | Current ORS ID | New ORS ID | Application created      | Before fix | Site name        |
| ------------------- | ---------------- | ------- | -------------- | ---------- | ------------------------ | ---------- | ---------------- |
| R26EX0000010001PL   | 2027             | 101     | 009            | 004        | 2026-03-10T11:20:00.000Z | Yes        | Harbour Plastics |

### A site that gives up an ORS ID, beside the row that takes it

Operators used ORS ID 001 for North Quay Recycling in 2026, but on the 2027 application it has 003. Lakeside Fibre, in the same registration, has 001 on the 2027 application, and operators used no ORS ID for it in 2026. Lakeside Fibre gives up 001, so its New ORS ID is blank, and North Quay Recycling takes 001. Neither change can be applied without the other, because the two sites would then share 001.

| Registration number | Application year | Site ID | Current ORS ID | New ORS ID | Application created      | Before fix | Site name            |
| ------------------- | ---------------- | ------- | -------------- | ---------- | ------------------------ | ---------- | -------------------- |
| R26EX0000020001FB   | 2027             | 201     | 001            |            | 2026-06-22T15:10:00.000Z | Yes        | Lakeside Fibre       |
| R26EX0000020001FB   | 2027             | 202     | 003            | 001        | 2026-06-22T15:10:00.000Z | Yes        | North Quay Recycling |

### Two sites in one registration that swap ORS IDs

Operators used ORS ID 002 for Eastgate Metals and 001 for Westgate Metals in 2026, but on the 2027 application each has the other's. Each change needs the other, because either one alone would give both sites the same ORS ID.

| Registration number | Application year | Site ID | Current ORS ID | New ORS ID | Application created      | Before fix | Site name       |
| ------------------- | ---------------- | ------- | -------------- | ---------- | ------------------------ | ---------- | --------------- |
| R26EX0000030001AL   | 2027             | 301     | 001            | 002        | 2026-05-04T08:00:00.000Z | Yes        | Eastgate Metals |
| R26EX0000030001AL   | 2027             | 302     | 002            | 001        | 2026-05-04T08:00:00.000Z | Yes        | Westgate Metals |

### One site on two applications in the same year

Operators used ORS ID 005 for Riverside Glass in 2026. The registration has an approved 2027 application and a newer 2027 application, and the site has 007 on both, so each application gives a row. The newer application was created after 08:38 UTC on 1 September 2026, so its row is marked No.

| Registration number | Application year | Application reference | Site ID | Current ORS ID | New ORS ID | Application created      | Before fix | Site name       |
| ------------------- | ---------------- | --------------------- | ------- | -------------- | ---------- | ------------------------ | ---------- | --------------- |
| R26EX0000040001GL   | 2027             | APP-0401              | 401     | 007            | 005        | 2026-02-03T09:45:00.000Z | Yes        | Riverside Glass |
| R26EX0000040001GL   | 2027             | APP-0402              | 402     | 007            | 005        | 2026-10-20T14:30:00.000Z | No         | Riverside Glass |

A site that already has the ORS ID operators used in 2026 on an application has no row for that application.
