/**
 * Commit-then-print. The business document is committed exactly once; printing
 * happens only after a successful commit, and a printing failure never rolls
 * back, repeats or duplicates the committed document. Retries only reprint.
 */
export interface PrintOutcome<T> {
  document: T
  printed: boolean
  printError: unknown
  /** Reprints the SAME committed document (never commits again). */
  retryPrint: () => Promise<PrintOutcome<T>>
}

export async function commitThenPrint<T>(commit: () => Promise<T>, print: (doc: T) => Promise<void>, opts: { autoPrint: boolean }): Promise<PrintOutcome<T>> {
  const document = await commit() // a failure here propagates: nothing was printed
  const attempt = async (): Promise<PrintOutcome<T>> => {
    try {
      await print(document)
      return { document, printed: true, printError: null, retryPrint: attempt }
    } catch (printError) {
      return { document, printed: false, printError, retryPrint: attempt }
    }
  }
  if (!opts.autoPrint) return { document, printed: false, printError: null, retryPrint: attempt }
  return attempt()
}
