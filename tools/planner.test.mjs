import {run} from './planner.mjs'
import assert from 'node:assert/strict'
const store=new Map(),api=({device,text})=>{if(text)store.set(device,text);return {snapshots:[...store]}}
const date='2026-12-29',call=q=>run('a'.repeat(64),q,api)
const save=async q=>call({...q,commit:true,revision:(await call(q)).revision})
const q={date,name:'test',m:960,len:60,g:3,action:'add'}
const {saved}=await save(q)
await assert.rejects(save(q),/Duplicate/)
await assert.rejects(save({...q,name:'conflict'}),/Overlap/)
await assert.rejects(save({...q,len:0}),/Invalid time/)
assert.deepEqual((await call({date})).free,[[480,960],[1020,1320]])
await save({action:'move',id:saved.id,date,m:600})
await save({action:'add',date:'',name:'Inbox'})
assert.equal((await call({date})).day[0].m,600)
assert.equal((await call({date:''})).day.length,1)
await assert.rejects(call({...q,revision:'old',commit:true}),/Schedule changed/)
console.log('OK')
