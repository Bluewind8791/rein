// Md.bold of frame/md.js: the ** a paste into a body editor gets.
"use strict"
const test = require("node:test")
const assert = require("node:assert")
const fs = require("fs")
const path = require("path")

const src = fs.readFileSync(path.join(__dirname, "../../frame/md.js"), "utf8")
const Md = new Function(`${src}\nreturn Md`)()
const b = s => ({ s, bold: true })
const p = s => ({ s, bold: false })

test("an answer in bold behind its question is marked", () => {
  assert.equal(Md.bold("기본값은 30일인가요? 네, 30일로", [p("기본값은 30일인가요? "), b("네, 30일로")]), "기본값은 30일인가요? **네, 30일로**")
})

test("the same words not bold before it are left alone", () => {
  assert.equal(Md.bold("30일? 30일", [p("30일? "), b("30일")]), "30일? **30일**")
})

test("bold over lines is marked line by line, bold pieces side by side as one", () => {
  assert.equal(Md.bold("질문\r\n답 하나\r\n\r\n답 둘", [p("질문\n"), b("답"), b(" 하나"), p("\n"), b("답\n  둘")]), "질문\r\n**답 하나**\r\n\r\n**답 둘**")
})

test("a piece the text lacks is passed over", () => {
  assert.equal(Md.bold("질문 답", [p("숨은 글"), p("질문"), b("답")]), "질문 **답**")
})

test("a line already marked, and text with no bold, stay as they are", () => {
  assert.equal(Md.bold("**답** 끝", [b("**답** 끝")]), "**답** 끝")
  assert.equal(Md.bold(" 질문  답 ", [p("질문 답")]), " 질문  답 ")
})

test("marked bold is drawn bold", () => {
  assert.match(Md.render("질문?**네**", {}), /질문\?<strong>네<\/strong>/)
})
