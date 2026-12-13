import express from 'express'
import { once } from 'node:events'
import { afterEach } from 'vitest'
import { mountAccountAuth } from '../src/auth/http.ts'

const servers = []
const origin = 'https://viesma.example'

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()))
        })
    )
  )
})

export async function authHttp(dependencies, config) {
  const app = express()
  app.use((_req, res, next) => {
    res.set('Access-Control-Allow-Origin', 'https://elsewhere.example')
    res.set('Access-Control-Allow-Credentials', 'true')
    next()
  })
  mountAccountAuth(app, { origin, secureCookies: true, trustLoopbackProxy: false, ...config }, dependencies)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  servers.push(server)
  const base = `http://127.0.0.1:${server.address().port}/api/auth`

  return function browser() {
    const cookies = new Map()
    async function request(path, { method = 'GET', body, headers } = {}) {
      const header = [...cookies].map(([key, value]) => `${key}=${value}`).join('; ')
      const response = await globalThis.fetch(`${base}/${path}`, {
        method,
        headers: { ...(header && { Cookie: header }), ...headers },
        body,
      })
      for (const cookie of response.headers.getSetCookie()) {
        const [pair] = cookie.split(';')
        const separator = pair.indexOf('=')
        const name = pair.slice(0, separator)
        const value = pair.slice(separator + 1)
        if (value) cookies.set(name, value)
        else cookies.delete(name)
      }
      return response
    }
    async function csrf() {
      const response = await request('csrf')
      return (await response.json()).csrfToken
    }
    async function post(path, body = {}, headers = {}, token) {
      return request(path, {
        method: 'POST',
        body: typeof body === 'string' ? body : JSON.stringify(body),
        headers: { Origin: origin, 'Content-Type': 'application/json', 'X-CSRF-Token': token ?? (await csrf()), ...headers },
      })
    }
    return { cookies, request, csrf, post }
  }
}
