import { describe, expect, it } from 'vitest';
import { cellToLatLng, findMapsLinks, isShortLink, parseMapsUrl, placeIdOf, sameName, splitName } from './gmapsLink';
import { haversine } from './geo';

const CASTLE = { lat: 34.6873, lng: 135.5262 };
const CASTLE_ID = 'ChIJ_TooXM3gAGARQR6hXH3QAQ8';

describe('글에서 링크 찾기', () => {
  it('휴대폰에서 공유한 글의 이름과 링크를 찾는다', () => {
    expect(findMapsLinks('오사카성\nhttps://maps.app.goo.gl/AbCd1234efGH5678?g_st=ac')).toEqual([
      { url: 'https://maps.app.goo.gl/AbCd1234efGH5678?g_st=ac', hint: '오사카성' },
    ]);
  });
  it('줄바꿈이 사라져 이름이나 한글이 붙어 있어도 링크만 떼어 낸다', () => {
    expect(findMapsLinks('오사카성https://maps.app.goo.gl/AbCd1234여기 가자')).toEqual([{ url: 'https://maps.app.goo.gl/AbCd1234', hint: '오사카성' }]);
  });
  it('여러 개를 한 번에 붙여 넣으면 각각의 이름을 가까운 줄에서 찾고, 같은 링크는 한 번만 센다', () => {
    const text = '이치란 도톤보리\n06-1234-5678\nhttps://maps.app.goo.gl/aaa111\n\n구로몬 시장\nhttps://maps.app.goo.gl/bbb222\nhttps://maps.app.goo.gl/aaa111';
    expect(findMapsLinks(text)).toEqual([
      { url: 'https://maps.app.goo.gl/aaa111', hint: '이치란 도톤보리' },
      { url: 'https://maps.app.goo.gl/bbb222', hint: '구로몬 시장' },
    ]);
  });
  it('http와 주소만 적은 링크도 https로 바꾸고, 뒤에 붙은 괄호와 마침표는 뺀다', () => {
    expect(findMapsLinks('(www.google.com/maps/place/Osaka+Castle).')[0].url).toBe('https://www.google.com/maps/place/Osaka+Castle');
    expect(findMapsLinks('http://maps.google.com/?cid=123')[0].url).toBe('https://maps.google.com/?cid=123');
  });
  it('평범한 검색어와 다른 사이트 주소는 링크로 보지 않는다', () => {
    for (const s of ['오사카성', 'google', 'https://www.google.com/', 'https://naver.me/abcd', 'https://maps.apple.com/?q=a', 'https://notgoogle.com/maps/place/x']) {
      expect(findMapsLinks(s)).toEqual([]);
    }
  });
  it('줄인 주소를 구별한다', () => {
    expect(isShortLink('https://maps.app.goo.gl/abc')).toBe(true);
    expect(isShortLink('https://goo.gl/maps/abc')).toBe(true);
    expect(isShortLink('https://www.google.com/maps/place/a')).toBe(false);
  });
});

describe('장소 번호', () => {
  it('앞 번호로 대략의 위치를 안다', () => {
    const marks: [string, number, number, number][] = [
      ['0x89c259a9b3117469', 40.7484, -73.9857, 300], // 엠파이어 스테이트 빌딩
      ['0x6b12ae665e892fdd', -33.8568, 151.2153, 300], // 시드니 오페라하우스
      ['0x6000e0cd5c283afd', 34.6873, 135.5262, 300], // 오사카성
      ['0x60188bbd9009ec09', 35.6586, 139.7454, 300], // 도쿄 타워
      ['0x357ca257a88e6aa9', 37.5512, 126.9882, 300], // N서울타워
      ['0x47e66e2964e34e2d', 48.8584, 2.2945, 3000], // 에펠탑: 2.5km 어긋나는 예. 그래서 '대략'으로만 쓴다
    ];
    for (const [id, lat, lng, within] of marks) expect(haversine(cellToLatLng(BigInt(id))!, { lat, lng })).toBeLessThan(within);
  });
  it('S2 번호가 아니면 null', () => {
    expect(cellToLatLng(0n)).toBeNull();
    expect(cellToLatLng(0xffffffffffffffffn)).toBeNull();
    expect(cellToLatLng(2n)).toBeNull();
  });
  it('두 번호를 구글 장소 ID로 바꾼다', () => {
    expect(placeIdOf(0x60188bbd9009ec09n, 0x481a93f0d2a409ddn)).toBe('ChIJCewJkL2LGGAR3Qmk0vCTGkg');
    expect(placeIdOf(0x6000e0cd5c283afdn, 0xf01d07d5ca11e41n)).toBe(CASTLE_ID);
  });
});

describe('구글 지도 주소 읽기', () => {
  it('컴퓨터 주소창: 이름, 정확한 좌표, 장소 ID', () => {
    const l = parseMapsUrl(
      'https://www.google.com/maps/place/Osaka+Castle/@34.6900,135.5100,14z/data=!3m2!4b1!5s0x6000e0cd7b1b1c6b:0x1f2f6d2f1c0a4b7a!4m6!3m5!1s0x6000e0cd5c283afd:0xf01d07d5ca11e41!8m2!3d34.6873153!4d135.5262013!16zL20vMDF4Zzdn?entry=ttu&g_ep=abc',
    )!;
    expect(l).toEqual({ kind: 'place', name: 'Osaka Castle', pos: { lat: 34.6873153, lng: 135.5262013 }, placeId: CASTLE_ID });
  });
  it('안드로이드 공유: 좌표 없이 이름, 주소, 장소 번호만 있다', () => {
    const name = encodeURIComponent('오사카성,+일본+〒540-0002+Osaka,+Chuo+Ward,+Osakajo,+1−1').replace(/%2B/g, '+').replace(/%2C/g, ',');
    const l = parseMapsUrl(`https://www.google.com/maps/place/${name}/data=!4m2!3m1!1s0x6000e0cd5c283afd:0xf01d07d5ca11e41!18m1!1e1?utm_source=mstt_1&entry=gps`)!;
    expect(l).toMatchObject({ kind: 'place', name: '오사카성', address: '일본 〒540-0002 Osaka, Chuo Ward, Osakajo, 1−1', placeId: CASTLE_ID, rough: true });
    expect(haversine(l.pos!, CASTLE)).toBeLessThan(300);
  });
  it('아이폰 공유: q와 ftid', () => {
    const l = parseMapsUrl(
      'https://maps.google.com/?q=Osaka+Castle,+1-1+Osakajo,+Chuo+Ward,+Osaka,+540-0002,+Japan&ftid=0x6000e0cd5c283afd:0xf01d07d5ca11e41&entry=gps&lucs=,94224825&g_st=ic',
    )!;
    expect(l).toMatchObject({ kind: 'place', name: 'Osaka Castle', address: '1-1 Osakajo, Chuo Ward, Osaka, 540-0002, Japan', placeId: CASTLE_ID, rough: true });
  });
  it('이름 없는 핀: 좌표만', () => {
    expect(parseMapsUrl('https://www.google.com/maps/search/5.811698,+-55.118891?entry=tts&g_ep=x')).toEqual({ kind: 'place', pos: { lat: 5.811698, lng: -55.118891 } });
    const dms = parseMapsUrl("https://www.google.com/maps/place/34%C2%B041'14.3%22N+135%C2%B031'34.3%22E/@34.68,135.52,17z/data=!3m1!4b1!4m4!3m3!8m2!3d34.687315!4d135.526201?entry=ttu")!;
    expect(dms).toEqual({ kind: 'place', pos: { lat: 34.687315, lng: 135.526201 } });
    const noData = parseMapsUrl("https://www.google.com/maps/place/33%C2%B051'25.0%22S+151%C2%B012'55.0%22E")!;
    expect(haversine(noData.pos!, { lat: -33.85694, lng: 151.21528 })).toBeLessThan(20);
  });
  it('플러스 코드: 진짜 장소면 떼고, 이름 없는 핀이면 이름으로 쓰지 않는다', () => {
    const shop = parseMapsUrl('https://www.google.com/maps/place/VGR4%2B5MC+Falafel+M.+Sahyoun,+Beirut,+Lebanon/data=!4m2!3m1!1s0x151f17215880a78f:0x729182bae99836b4!18m1!1e1')!;
    expect(shop).toMatchObject({ name: 'Falafel M. Sahyoun', address: 'Beirut, Lebanon' });
    const pin = parseMapsUrl('https://www.google.com/maps/place/MGPG%2BW8+Osaka,+Japan/@34.68,135.52,17z/data=!8m2!3d34.6873!4d135.5258')!;
    expect(pin.name).toBeUndefined();
    expect(pin.address).toBe('MGPG+W8 Osaka, Japan');
    expect(pin.pos).toEqual({ lat: 34.6873, lng: 135.5258 });
  });
  it('공식 주소 형식과 예전 형식', () => {
    expect(parseMapsUrl(`https://www.google.com/maps/search/?api=1&query=Osaka+Castle&query_place_id=${CASTLE_ID}`)).toEqual({ kind: 'place', name: 'Osaka Castle', placeId: CASTLE_ID });
    expect(parseMapsUrl('https://maps.google.com/maps?z=16&q=Mezza9%401.3067198,103.83282')).toEqual({ kind: 'place', name: 'Mezza9', pos: { lat: 1.3067198, lng: 103.83282 } });
    expect(parseMapsUrl('https://www.google.com/maps?q=34.6873,135.5262(오사카성)')).toEqual({ kind: 'place', name: '오사카성', pos: CASTLE });
    expect(parseMapsUrl('https://maps.google.com/?cid=1081394168880078401', '오사카성')).toEqual({
      kind: 'place',
      name: '오사카성',
      mapsUrl: 'https://maps.google.com/?cid=1081394168880078401',
    });
  });
  it('검색 화면은 검색어를 이름으로, 보고 있던 곳을 대략의 위치로', () => {
    expect(parseMapsUrl('https://www.google.com/maps/search/%EB%9D%BC%EB%A9%98/@34.6687,135.5013,15z/data=!3m1!4b1')).toEqual({
      kind: 'place',
      name: '라멘',
      pos: { lat: 34.6687, lng: 135.5013 },
      rough: true,
    });
    expect(parseMapsUrl('https://www.google.com/search?q=%EC%98%A4%EC%82%AC%EC%B9%B4%EC%84%B1&kgmid=/m/01xg7g')).toEqual({ kind: 'place', name: '오사카성' });
  });
  it('장소가 아닌 링크를 구별한다', () => {
    expect(parseMapsUrl('https://www.google.com/maps/dir/Namba/Umeda/@34.68,135.5,14z')?.kind).toBe('dir');
    expect(parseMapsUrl('https://www.google.com/maps/dir/?api=1&destination=34.6,135.5')?.kind).toBe('dir');
    expect(parseMapsUrl('https://www.google.com/maps/@34.6868264,135.4947672,13z/data=!4m3!11m2!2sAbCdEf123!3e3?entry=tts')?.kind).toBe('list');
    expect(parseMapsUrl('https://www.google.com/maps/placelists/list/abc')?.kind).toBe('list');
    expect(parseMapsUrl('https://www.google.com/maps/@34.68,135.52,15z')).toEqual({ kind: 'view', pos: { lat: 34.68, lng: 135.52 } });
  });
  it('쿠키 동의 화면에 감싸인 주소도 읽는다', () => {
    const inner = encodeURIComponent('https://www.google.com/maps/place/Osaka+Castle/data=!4m2!3m1!1s0x6000e0cd5c283afd:0xf01d07d5ca11e41');
    expect(parseMapsUrl(`https://consent.google.com/ml?continue=${inner}&gl=DE`)).toMatchObject({ name: 'Osaka Castle', placeId: CASTLE_ID });
  });
  it('구글이 아니거나 지도가 아닌 주소는 null', () => {
    for (const u of ['https://example.com/maps/place/a', 'https://www.google.com/', 'https://mail.google.com/maps/place/a', 'nonsense', 'https://google.com.evil.kr/maps/place/a']) {
      expect(parseMapsUrl(u)).toBeNull();
    }
  });
});

describe('이름과 주소 나누기', () => {
  it('함께 온 이름을 기준으로 나눈다', () => {
    expect(splitName('Dotonbori Kukuru, Main Branch, 1-10-5 Dotonbori', 'Dotonbori Kukuru, Main Branch')).toEqual({ name: 'Dotonbori Kukuru, Main Branch', address: '1-10-5 Dotonbori' });
    expect(splitName('대한민국 서울특별시 종로구 사직로 161 경복궁', '경복궁')).toEqual({ name: '경복궁', address: '대한민국 서울특별시 종로구 사직로 161' });
  });
  it('주소가 먼저 오는 일본어·한국어 표기', () => {
    expect(splitName('〒540-0002 大阪府大阪市中央区大阪城1−1 大阪城')).toEqual({ name: '大阪城', address: '〒540-0002 大阪府大阪市中央区大阪城1−1' });
    expect(splitName('〒542-0071 大阪府大阪市中央区道頓堀1丁目7−21 中座くいだおれビル 1F 一蘭 道頓堀店 別館')).toMatchObject({ name: '一蘭 道頓堀店 別館' });
    expect(splitName('대한민국 서울특별시 종로구 사직로 161 경복궁')).toMatchObject({ name: '경복궁' });
  });
  it('쉼표가 있어도 뒤가 주소가 아니면 이름 그대로', () => {
    expect(splitName('Pablo, Shinsaibashi')).toEqual({ name: 'Pablo, Shinsaibashi' });
    expect(splitName('이치란 도톤보리점 본관, 일본 〒542-0084 Osaka')).toEqual({ name: '이치란 도톤보리점 본관', address: '일본 〒542-0084 Osaka' });
    expect(splitName('')).toEqual({});
  });
  it('이름 비교는 띄어쓰기와 기호를 무시한다', () => {
    expect(sameName('一蘭 道頓堀店', '一蘭道頓堀店 別館')).toBe(true);
    expect(sameName('Osaka Castle', 'osaka castle park')).toBe(true);
    expect(sameName('오사카성', '난바역')).toBe(false);
  });
});
