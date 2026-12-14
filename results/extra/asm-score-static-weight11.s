+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0x1e0
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x1cc
+0x24: mov x13, x1
+0x28: ldr w15, [x1, #0xc]  ; implicit exception: dispatches to +0x1ac
+0x2c: cbz w15, #+0x188
+0x30: sub w10, w15, #1
+0x34: cmp w10, w15
+0x38: b.hs #+0x190
+0x3c: ldr x11, [x1, #0x10]
+0x40: lsr x14, x11, #0x21
+0x44: eor x11, x14, x11
+0x48: mov x3, #0x8ccd
+0x4c: movk x3, #0xed55, lsl #16
+0x50: movk x3, #0xafd7, lsl #32
+0x54: movk x3, #0xff51, lsl #48
+0x58: mul x11, x11, x3
+0x5c: lsr x14, x11, #0x21
+0x60: eor x11, x14, x11
+0x64: mov x2, #0xec53
+0x68: movk x2, #0x1a85, lsl #16
+0x6c: movk x2, #0xb9fe, lsl #32
+0x70: movk x2, #0xc4ce, lsl #48
+0x74: mul x11, x11, x2
+0x78: lsr x14, x11, #0x21
+0x7c: eor x11, x14, x11
+0x80: mov x1, #0xb
+0x84: mov w12, #1
+0x88: mul x0, x11, x1
+0x8c: cmp w10, #1
+0x90: b.le #+0x130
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
+0xc4: ldr x17, [x16, #0x10]
+0xc8: lsr x4, x17, #0x21
+0xcc: eor x17, x4, x17
+0xd0: ldr x16, [x16, #0x18]
+0xd4: mul x17, x17, x3
+0xd8: lsr x4, x16, #0x21
+0xdc: eor x16, x4, x16
+0xe0: lsr x4, x17, #0x21
+0xe4: eor x17, x4, x17
+0xe8: mul x16, x16, x3
+0xec: mul x17, x17, x2
+0xf0: lsr x4, x16, #0x21
+0xf4: eor x16, x4, x16
+0xf8: lsr x4, x17, #0x21
+0xfc: eor x17, x4, x17
+0x100: madd x17, x17, x1, x0
+0x104: mul x16, x16, x2
+0x108: lsr x0, x16, #0x21
+0x10c: eor x16, x0, x16
+0x110: add w12, w12, #2
+0x114: madd x0, x16, x1, x17
+0x118: cmp w12, w14
+0x11c: b.lt #+0xc0
+0x120: ldr x14, [x28, #0x30]  ; ImmutableOopMap {r13=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.jit.Scoring::scoreStatic@39 (line 41)
+0x124: ldr wzr, [x14]  ;   {poll}
+0x128: cmp w12, w10
+0x12c: b.lt #+0x98
+0x130: cmp w12, w15
+0x134: b.ge #+0x170
+0x138: add x10, x13, w12, sxtw #3
+0x13c: ldr x10, [x10, #0x10]
+0x140: lsr x11, x10, #0x21
+0x144: eor x10, x11, x10
+0x148: mul x10, x10, x3
+0x14c: lsr x11, x10, #0x21
+0x150: eor x10, x11, x10
+0x154: mul x10, x10, x2
+0x158: lsr x11, x10, #0x21
+0x15c: eor x10, x11, x10
+0x160: add w12, w12, #1
+0x164: madd x0, x10, x1, x0
+0x168: cmp w12, w15
+0x16c: b.lt #+0x138
+0x170: ldp x29, x30, [sp, #0x20]
+0x174: add sp, sp, #0x30
+0x178: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x17c: cmp sp, x8
+0x180: b.hi #+0x1c0
+0x184: ret 
+0x188: mov x0, xzr
+0x18c: b #+0x170
+0x190: mov w1, #-0x92
+0x194: mov x29, x13
+0x198: str w15, [sp, #4]
+0x19c: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.jit.Scoring::scoreStatic@15 (line 41)
    ;   {runtime_call UncommonTrapBlob}
+0x1a0: nop  ;   {post_call_nop}
+0x1a4: movk xzr, #0x298
+0x1a8: movk xzr, #0x100
+0x1ac: mov w1, #-0xa
+0x1b0: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.jit.Scoring::scoreStatic@5 (line 41)
    ;   {runtime_call UncommonTrapBlob}
+0x1b4: nop  ;   {post_call_nop}
+0x1b8: movk xzr, #0x2ac
+0x1bc: movk xzr, #0x200
+0x1c0: adr x8, #+0x178  ;   {internal_word}
+0x1c4: str x8, [x28, #0x4c0]
+0x1c8: b #<outside>  ;   {runtime_call SafepointBlob}
+0x1cc: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0x1d0: movk x8, #0x1dd4, lsl #16
+0x1d4: movk x8, #1, lsl #32
+0x1d8: blr x8
+0x1dc: b #+0x24
+0x1e0: udf #1  ;   {entry_guard}
+0x1e4: udf #0
