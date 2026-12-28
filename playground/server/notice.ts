// One message for the reader, kept from the answer to a form until the page that the
// redirect brings. It cannot go in the URL: Turbo morphs only a redirect to the very same
// one. Like the settings it is one for the whole server, so another tab that loads a page
// in between takes it. An application keeps it in the reader's session (a "flash").

let notice = "";

export function setNotice(text: string): void {
  notice = text;
}

/** The message, if there is one. It is said once. */
export function takeNotice(): string {
  const text = notice;
  notice = "";
  return text;
}
