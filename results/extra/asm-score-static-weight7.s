+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0x1f4
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x1e0
+0x24: mov x13, x1
+0x28: ldr w15, [x1, #0xc]  ; implicit exception: dispatches to +0x1c0
+0x2c: cbz w15, #+0x19c
+0x30: sub w10, w15, #1
+0x34: cmp w10, w15
+0x38: b.hs #+0x1a4
+0x3c: ldr x11, [x13, #0x10]
+0x40: lsr x14, x11, #0x21
+0x44: eor x11, x14, x11
+0x48: mov x2, #0x8ccd
+0x4c: movk x2, #0xed55, lsl #16
+0x50: movk x2, #0xafd7, lsl #32
+0x54: movk x2, #0xff51, lsl #48
+0x58: mul x11, x11, x2
+0x5c: lsr x14, x11, #0x21
+0x60: eor x11, x14, x11
+0x64: mov x1, #0xec53
+0x68: movk x1, #0x1a85, lsl #16
+0x6c: movk x1, #0xb9fe, lsl #32
+0x70: movk x1, #0xc4ce, lsl #48
+0x74: mul x11, x11, x1
+0x78: lsr x14, x11, #0x21
+0x7c: eor x11, x14, x11
+0x80: lsl x14, x11, #3
+0x84: mov w12, #1
+0x88: sub x0, x14, x11
+0x8c: cmp w10, #1
+0x90: b.le #+0x13c
+0x94: mov w11, #0x7d0
+0x98: sub w14, w15, w12
+0x9c: cmp w10, w12
+0xa0: sub w16, w14, #1
+0xa4: csel w16, wzr, w16, lt
+0xa8: cmp w16, #0x7d0
+0xac: csel w16, w11, w16, hi
+0xb0: add w14, w16, w12
+0xb4: nop 
+0xb8: nop 
+0xbc: nop 
+0xc0: add x16, x13, w12, sxtw #3
+0xc4: ldp x17, x16, [x16, #0x10]
+0xc8: lsr x3, x17, #0x21
+0xcc: eor x17, x3, x17
+0xd0: lsr x3, x16, #0x21
+0xd4: eor x16, x3, x16
+0xd8: mul x17, x17, x2
+0xdc: mul x16, x16, x2
+0xe0: lsr x3, x17, #0x21
+0xe4: eor x17, x3, x17
+0xe8: lsr x3, x16, #0x21
+0xec: eor x16, x3, x16
+0xf0: mul x17, x17, x1
+0xf4: mul x16, x16, x1
+0xf8: lsr x3, x17, #0x21
+0xfc: eor x17, x3, x17
+0x100: lsr x3, x16, #0x21
+0x104: eor x16, x3, x16
+0x108: lsl x3, x17, #3
+0x10c: sub x17, x3, x17
+0x110: lsl x3, x16, #3
+0x114: sub x16, x3, x16
+0x118: add x17, x0, x17
+0x11c: add w12, w12, #2
+0x120: add x0, x17, x16
+0x124: cmp w12, w14
+0x128: b.lt #+0xc0
+0x12c: ldr x14, [x28, #0x30]  ; ImmutableOopMap {r13=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.jit.Scoring::scoreStatic@39 (line 41)
+0x130: ldr wzr, [x14]  ;   {poll}
+0x134: cmp w12, w10
+0x138: b.lt #+0x98
+0x13c: cmp w12, w15
+0x140: b.ge #+0x184
+0x144: add x10, x13, w12, sxtw #3
+0x148: ldr x10, [x10, #0x10]
+0x14c: lsr x11, x10, #0x21
+0x150: eor x10, x11, x10
+0x154: mul x10, x10, x2
+0x158: lsr x11, x10, #0x21
+0x15c: eor x10, x11, x10
+0x160: mul x10, x10, x1
+0x164: lsr x11, x10, #0x21
+0x168: eor x10, x11, x10
+0x16c: lsl x11, x10, #3
+0x170: sub x10, x11, x10
+0x174: add w12, w12, #1
+0x178: add x0, x0, x10
+0x17c: cmp w12, w15
+0x180: b.lt #+0x144
+0x184: ldp x29, x30, [sp, #0x20]
+0x188: add sp, sp, #0x30
+0x18c: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x190: cmp sp, x8
+0x194: b.hi #+0x1d4
+0x198: ret 
+0x19c: mov x0, xzr
+0x1a0: b #+0x184
+0x1a4: mov w1, #-0x92
+0x1a8: mov x29, x13
+0x1ac: str w15, [sp, #4]
+0x1b0: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.jit.Scoring::scoreStatic@15 (line 41)
    ;   {runtime_call UncommonTrapBlob}
+0x1b4: nop  ;   {post_call_nop}
+0x1b8: movk xzr, #0x2ac
+0x1bc: movk xzr, #0x100
+0x1c0: mov w1, #-0xa
+0x1c4: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.jit.Scoring::scoreStatic@5 (line 41)
    ;   {runtime_call UncommonTrapBlob}
+0x1c8: nop  ;   {post_call_nop}
+0x1cc: movk xzr, #0x2c0
+0x1d0: movk xzr, #0x200
+0x1d4: adr x8, #+0x18c  ;   {internal_word}
+0x1d8: str x8, [x28, #0x4c0]
+0x1dc: b #<outside>  ;   {runtime_call SafepointBlob}
+0x1e0: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0x1e4: movk x8, #0x1b54, lsl #16
+0x1e8: movk x8, #1, lsl #32
+0x1ec: blr x8
+0x1f0: b #+0x24
+0x1f4: udf #1  ;   {entry_guard}
