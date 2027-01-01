/** Whether what the person picked is still the same as now — asked after an answer came. A view asks for the picked thing and draws the answer
 *  later; when the person has picked another thing meanwhile, the late answer is not drawn: it would show one thing under another's name.
 *  @param picked reads the pick of the view, as it is at the moment of the call */
export function samePick(picked: () => string): () => boolean {
  const asked = picked();
  return () => picked() === asked;
}
