if (location.protocol === "file:") {
  document.getElementById("launch").hidden = true;
  document.getElementById("home-help").hidden = true;
  const viewer = document.getElementById("local-viewer");
  viewer.search = location.search;
  viewer.hash = location.hash;
  document.getElementById("local-launch").hidden = false;
} else {
  import("./app.js");
}
