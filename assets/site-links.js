(() => {
  "use strict";
  // The tour and the explorer read the same six questions: the tour calls the id ?q=, the explorer ?case=.
  // The explorer's links into the tour carry whichever of the six it is showing, so the tour opens on that question.
  const tourIds = new Set(["blood-street", "saw-thanda", "icc-knockout", "the-newcomers", "erik-hort", "southeast-library"]);
  const links = [...document.querySelectorAll("[data-site-tour]")];
  function sync() {
    const id = new URLSearchParams(location.search).get("case");
    const query = tourIds.has(id) ? "?q=" + id : "";
    for (const link of links) link.setAttribute("href", "tour/index.html" + query);
  }
  const replaceState = history.replaceState.bind(history);
  history.replaceState = (...args) => { replaceState(...args); sync(); };
  sync();
})();
