/**
 * `@sillplate/auth` 가 쓰는 better-auth 는 여러 프레임워크와 DB 를 선택 peer 로 적는다. 그대로 두면 이 저장소에 있는 웹과
 * 시험의 도구가 서버의 배포 의존성으로 이어진다. 서버가 정말 쓰는 것만 남긴다. lockfile 에 이 파일의 해시가 들어가므로 이미지를 만들 때도 함께 복사한다.
 */
const USED = ['@opentelemetry/api', 'kysely']

module.exports = {
  hooks: {
    readPackage(pkg) {
      if (pkg.name !== 'better-auth' && !pkg.name?.startsWith('@better-auth/')) return pkg
      for (const name of Object.keys(pkg.peerDependenciesMeta ?? {})) {
        if (USED.includes(name)) continue
        delete pkg.peerDependencies[name]
        delete pkg.peerDependenciesMeta[name]
      }
      return pkg
    },
  },
}
