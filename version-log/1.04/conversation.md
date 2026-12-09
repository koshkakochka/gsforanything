# GS 1.04 — version request

### User
Make a new version visible in Meta Settings too. Bump the GS app version for this release (follow the existing versioning scheme if there is one, e.g. package.json or a version constant; otherwise start a semver and bump the minor). Show it in the Meta Settings panel, for example as 'Version X.Y.Z' plus a short build/commit and date, sourced from one constant so dev and prod show their own builds. Make sure it's included in what goes to main/prod in this same push, and add it to dev too. Verify on gsforanything.com that Meta Settings shows the new version, and report the version string.

### User
Visible and selectable. If Meta Settings already has a version picker or selector of GS versions or builds, add this new release as an option there: visible, selectable and working, ideally the default/latest, with older versions still pickable. If there's no such selector, make the version text user-selectable (user-select:text, one element so it copies in one drag) and add a simple version selector if one exists elsewhere in the app. Report exactly what you found and did.
