+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0x204
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x1f0
+0x24: mov x14, x1
+0x28: ldr w10, [x1, #0xc]  ; implicit exception: dispatches to +0x1d0
+0x2c: cbz w10, #+0x188
+0x30: sxtw x11, w10
+0x34: add x12, x11, #1
+0x38: and x12, x12, #0xfffffffffffffffe
+0x3c: sxtw x12, w12
+0x40: mov x15, #0x7010  ;   {oop(a 'java/lang/Class'{0x00000070c0467010} = 'meetup/cpu/CacheProbe')}
+0x44: movk x15, #0xc046, lsl #16
+0x48: movk x15, #0x70, lsl #32
+0x4c: sub x13, x12, #2
+0x50: sub x12, x12, #1
+0x54: ldr x2, [x15, #0x80]
+0x58: cmp x13, x11
+0x5c: b.hs #+0x190
+0x60: cmp w10, #1
+0x64: b.ls #+0x190
+0x68: cmp x12, x11
+0x6c: b.hs #+0x190
+0x70: mov w8, #0x7ffffffe
+0x74: cmp w10, w8
+0x78: b.gt #+0x1b0
+0x7c: ldp x12, x15, [x1, #0x10]
+0x80: eor x12, x12, x2
+0x84: add x12, x12, x15
+0x88: sub w13, w10, #6
+0x8c: mov w11, #2
+0x90: eor x0, x12, x2
+0x94: cmp w13, #2
+0x98: b.le #+0x140
+0x9c: mov w12, #0x1f40
+0xa0: sub w16, w10, w11
+0xa4: cmp w13, w11
+0xa8: sub w15, w16, #6
+0xac: csel w15, wzr, w15, lt
+0xb0: mov w8, #0x1f40
+0xb4: cmp w15, w8
+0xb8: csel w15, w12, w15, hi
+0xbc: add w15, w15, w11
+0xc0: add x1, x14, w11, sxtw #3
+0xc4: ldr x16, [x1, #0x10]
+0xc8: add x16, x0, x16
+0xcc: ldr x17, [x1, #0x18]
+0xd0: eor x16, x16, x2
+0xd4: add x16, x16, x17
+0xd8: ldr x0, [x1, #0x20]
+0xdc: eor x16, x16, x2
+0xe0: add x16, x16, x0
+0xe4: ldr x17, [x1, #0x28]
+0xe8: eor x16, x16, x2
+0xec: add x16, x16, x17
+0xf0: ldr x0, [x1, #0x30]
+0xf4: eor x16, x16, x2
+0xf8: add x16, x16, x0
+0xfc: ldr x17, [x1, #0x38]
+0x100: eor x16, x16, x2
+0x104: add x16, x16, x17
+0x108: ldr x0, [x1, #0x40]
+0x10c: eor x16, x16, x2
+0x110: add x16, x16, x0
+0x114: ldr x17, [x1, #0x48]
+0x118: eor x16, x16, x2
+0x11c: add x16, x16, x17
+0x120: add w11, w11, #8
+0x124: eor x0, x16, x2
+0x128: cmp w11, w15
+0x12c: b.lt #+0xc0
+0x130: ldr x15, [x28, #0x30]  ; ImmutableOopMap {r14=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.CacheProbe::sumXorInside@39 (line 997)
+0x134: ldr wzr, [x15]  ;   {poll}
+0x138: cmp w11, w13
+0x13c: b.lt #+0xa0
+0x140: cmp w11, w10
+0x144: b.ge #+0x170
+0x148: add x12, x14, w11, sxtw #3
+0x14c: ldr x13, [x12, #0x10]
+0x150: add x13, x0, x13
+0x154: ldr x12, [x12, #0x18]
+0x158: eor x13, x13, x2
+0x15c: add x12, x13, x12
+0x160: add w11, w11, #2
+0x164: eor x0, x12, x2
+0x168: cmp w11, w10
+0x16c: b.lt #+0x148
+0x170: ldp x29, x30, [sp, #0x20]
+0x174: add sp, sp, #0x30
+0x178: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x17c: cmp sp, x8
+0x180: b.hi #+0x1e4
+0x184: ret 
+0x188: mov x0, xzr
+0x18c: b #+0x170
+0x190: mov w1, #-0x92
+0x194: mov x29, x14
+0x198: str x2, [sp]
+0x19c: str w10, [sp, #8]
+0x1a0: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.CacheProbe::sumXorInside@13 (line 997)
    ;   {runtime_call UncommonTrapBlob}
+0x1a4: nop  ;   {post_call_nop}
+0x1a8: movk xzr, #0x29c
+0x1ac: movk xzr, #0x100
+0x1b0: mov w1, #-0x9a
+0x1b4: mov x29, x14
+0x1b8: str x2, [sp]
+0x1bc: str w10, [sp, #8]
+0x1c0: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.CacheProbe::sumXorInside@13 (line 997)
    ;   {runtime_call UncommonTrapBlob}
+0x1c4: nop  ;   {post_call_nop}
+0x1c8: movk xzr, #0x2bc
+0x1cc: movk xzr, #0x200
+0x1d0: mov w1, #-0xa
+0x1d4: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.cpu.CacheProbe::sumXorInside@12 (line 997)
    ;   {runtime_call UncommonTrapBlob}
+0x1d8: nop  ;   {post_call_nop}
+0x1dc: movk xzr, #0x2d0
+0x1e0: movk xzr, #0x300
+0x1e4: adr x8, #+0x178  ;   {internal_word}
+0x1e8: str x8, [x28, #0x4c0]
+0x1ec: b #<outside>  ;   {runtime_call SafepointBlob}
+0x1f0: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0x1f4: movk x8, #0x1dd4, lsl #16
+0x1f8: movk x8, #1, lsl #32
+0x1fc: blr x8
+0x200: b #+0x24
+0x204: udf #1  ;   {entry_guard}
