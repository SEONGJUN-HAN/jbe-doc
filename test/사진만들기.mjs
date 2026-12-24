// 시험용 사진: 왼쪽 위 1/4만 빨간 BMP를 코드로 만든다(저장소에 사진 파일을 두지 않으려고)
export function bmp(w, h) {
  const row = Math.ceil(w * 3 / 4) * 4, b = Buffer.alloc(54 + row * h);
  b.write("BM"); b.writeUInt32LE(b.length, 2); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14);
  b.writeInt32LE(w, 18); b.writeInt32LE(h, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const red = y >= h / 2 && x < w / 2, p = 54 + y * row + x * 3;   // BMP는 아래 줄부터
    b[p] = red ? 0 : 180; b[p + 1] = red ? 0 : 120; b[p + 2] = red ? 220 : 60;
  }
  return b;
}
/** JPEG 앞에 방향 값(6 = 오른쪽으로 90도 돌려 봐야 함)과 표식 글자가 든 EXIF를 끼운다 */
export function withExif(jpg, orientation, mark) {
  const t = Buffer.from(mark + "\0", "latin1"), tiff = Buffer.alloc(8 + 2 + 24 + 4 + t.length);
  tiff.write("II*\0", 0, "latin1"); tiff.writeUInt32LE(8, 4); tiff.writeUInt16LE(2, 8);
  tiff.writeUInt16LE(0x010f, 10); tiff.writeUInt16LE(2, 12); tiff.writeUInt32LE(t.length, 14); tiff.writeUInt32LE(38, 18);
  tiff.writeUInt16LE(0x0112, 22); tiff.writeUInt16LE(3, 24); tiff.writeUInt32LE(1, 26); tiff.writeUInt16LE(orientation, 30);
  t.copy(tiff, 38);
  const body = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]), head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([jpg.subarray(0, 2), head, body, jpg.subarray(2)]);
}
