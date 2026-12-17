+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0x1cc
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x1b8
+0x24: mov x13, x1
+0x28: ldr w15, [x1, #0xc]  ; implicit exception: dispatches to +0x198
+0x2c: cbz w15, #+0x174
+0x30: sub w10, w15, #1
+0x34: cmp w10, w15
+0x38: b.hs #+0x17c
+0x3c: ldr x11, [x1, #0x10]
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
+0x80: mov w12, #1
+0x84: lsl x0, x11, #1
+0x88: cmp w10, #1
+0x8c: b.le #+0x11c
+0x90: mov w11, #0x7d0
+0x94: sub w14, w15, w12
+0x98: cmp w10, w12
+0x9c: sub w16, w14, #1
+0xa0: csel w16, wzr, w16, lt
+0xa4: cmp w16, #0x7d0
+0xa8: csel w16, w11, w16, hi
+0xac: add w14, w16, w12
+0xb0: add x16, x13, w12, sxtw #3
+0xb4: ldp x17, x16, [x16, #0x10]
+0xb8: lsr x3, x17, #0x21
+0xbc: eor x17, x3, x17
+0xc0: lsr x3, x16, #0x21
+0xc4: eor x16, x3, x16
+0xc8: mul x17, x17, x2
+0xcc: mul x16, x16, x2
+0xd0: lsr x3, x17, #0x21
+0xd4: eor x17, x3, x17
+0xd8: lsr x3, x16, #0x21
+0xdc: eor x16, x3, x16
+0xe0: mul x17, x17, x1
+0xe4: mul x16, x16, x1
+0xe8: lsr x3, x17, #0x21
+0xec: eor x17, x3, x17
+0xf0: lsr x3, x16, #0x21
+0xf4: eor x16, x3, x16
+0xf8: add x17, x0, x17, lsl #1
+0xfc: add w12, w12, #2
+0x100: add x0, x17, x16, lsl #1
+0x104: cmp w12, w14
+0x108: b.lt #+0xb0
+0x10c: ldr x14, [x28, #0x30]  ; ImmutableOopMap {r13=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.jit.Scoring::scoreStatic@39 (line 41)
+0x110: ldr wzr, [x14]  ;   {poll}
+0x114: cmp w12, w10
+0x118: b.lt #+0x94
+0x11c: cmp w12, w15
+0x120: b.ge #+0x15c
+0x124: add x10, x13, w12, sxtw #3
+0x128: ldr x10, [x10, #0x10]
+0x12c: lsr x11, x10, #0x21
+0x130: eor x10, x11, x10
+0x134: mul x10, x10, x2
+0x138: lsr x11, x10, #0x21
+0x13c: eor x10, x11, x10
+0x140: mul x10, x10, x1
+0x144: lsr x11, x10, #0x21
+0x148: eor x10, x11, x10
+0x14c: add w12, w12, #1
+0x150: add x0, x0, x10, lsl #1
+0x154: cmp w12, w15
+0x158: b.lt #+0x124
+0x15c: ldp x29, x30, [sp, #0x20]
+0x160: add sp, sp, #0x30
+0x164: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x168: cmp sp, x8
+0x16c: b.hi #+0x1ac
+0x170: ret 
+0x174: mov x0, xzr
+0x178: b #+0x15c
+0x17c: mov w1, #-0x92
+0x180: mov x29, x13
+0x184: str w15, [sp, #4]
+0x188: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.jit.Scoring::scoreStatic@15 (line 41)
    ;   {runtime_call UncommonTrapBlob}
+0x18c: nop  ;   {post_call_nop}
+0x190: movk xzr, #0x284
+0x194: movk xzr, #0x100
+0x198: mov w1, #-0xa
+0x19c: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.jit.Scoring::scoreStatic@5 (line 41)
    ;   {runtime_call UncommonTrapBlob}
+0x1a0: nop  ;   {post_call_nop}
+0x1a4: movk xzr, #0x298
+0x1a8: movk xzr, #0x200
+0x1ac: adr x8, #+0x164  ;   {internal_word}
+0x1b0: str x8, [x28, #0x4c0]
+0x1b4: b #<outside>  ;   {runtime_call SafepointBlob}
+0x1b8: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0x1bc: movk x8, #0x1bd4, lsl #16
+0x1c0: movk x8, #1, lsl #32
+0x1c4: blr x8
+0x1c8: b #+0x24
+0x1cc: udf #1  ;   {entry_guard}
