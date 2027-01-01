/**
 * 앱을 새로 연다 — 로그인한 사람이 바뀌었을 때. 메모리에 남은 앞 사람의 것이 모두 사라지고, 쿠키로 지금 사람이 되살아난다. 앞 화면은 방문
 * 기록에서 바뀐다.
 */
export function reopenApp(path: string): void {
  window.location.replace(path)
}
