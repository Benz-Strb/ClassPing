// ทำทีละงานตามลำดับที่เข้ามา งานก่อนหน้าพังก็ทำงานถัดไปต่อ
export function inTurn() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> => {
    const run = last.then(job, job);
    last = run.catch(() => undefined);
    return run;
  };
}
