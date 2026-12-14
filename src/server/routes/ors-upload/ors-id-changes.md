# About the ORS ID changes list

The list shows every overseas reprocessing site (ORS) whose ORS ID will change in the registration service. Each change either gives a copy of a site the ORS ID the site has in 2026, which is the one operators use in their summary logs, or moves a copy off an ORS ID that a different site holds in 2026. Please read each row, mark any change that should not be made, and send the rows you mark to Femi.

## What a row is

The registration service keeps a separate copy of a site on every application that names it, so one site can have a copy on each year's application. Each row is one of those copies whose ORS ID will change. A site can therefore appear on several rows.

## Rows that go together

A row with a blank New ORS ID goes with any row in the same registration whose New ORS ID is its Current ORS ID. Keep those rows together or mark them together. The registration service refuses a registration's changes if two sites in it would share an ORS ID.

## The columns

- **Registration number.** The registration the site is listed under.
- **Accreditation number.** The accreditation that registration holds in the application's year. It is blank where the registration service records no granted accreditation number for that registration in that year.
- **Registration material.** The packaging material of the registration. It is blank where the registration service holds none.
- **Application year.** The year of the application this copy of the site is on.
- **Application reference.** The reference of that application. It is blank where the registration service holds no reference for it.
- **Site ID.** The registration service's identifier for this copy of the site. It tells two copies apart when the other columns match.
- **Current ORS ID.** The ORS ID this copy has in the registration service today. It is blank where this copy has no ORS ID.
- **New ORS ID.** The ORS ID this copy will have, which is the site's 2026 ORS ID. A blank means that a different site in the same registration holds this copy's current ORS ID in 2026, so this copy gives it up. The registration service then gives this copy a new ORS ID of its own.
- **Application created.** The date and time the application was created. It is blank for applications created before the registration service started recording that.
- **In period.** Yes where the application was created before 08:38 UTC on 1 September 2026, or has no creation date. No otherwise.
- **Operator name.** The operator that holds the registration.
- **Site name, Site country and Site address.** The site as this copy records it. Copies of one site can differ in these details, and any of them is blank where this copy does not record it.

## What "In period" means

Only the ORS IDs that the registration service got wrong should be corrected. The registration service made those mistakes when it copied an application's sites, until a fix reached production at 08:38 UTC on 1 September 2026. A copy on an application created before then is the most likely to carry a wrong ORS ID, so the list marks it Yes. A row marked No that has a New ORS ID most likely shows a change the operator made themselves, so it is likely one to mark as not to be made. A row with a blank New ORS ID follows the rows it goes with, whatever its In period marking.

The column only marks rows. It does not leave any change out of the list.
