	nop
	nop
	nop
	ldr	w8, [x1, #8]
	ldr	w10, [x9, #8]
	cmp	w8, w10
	b.eq	#8
	b	#-5620892
	nop
	sub	x9, sp, #20, lsl #12            // =81920
	str	xzr, [x9]
	sub	sp, sp, #48
	stp	x29, x30, [sp, #32]
	ldr	w8, #404
	ldr	w9, [x28, #32]
	cmp	x8, x9
	b.ne	#372
	ldr	w29, [x1, #16]
	add	x1, x27, x29, lsl #3
	ldr	w17, [x1, #12]
	cbz	w17, #292
	sub	w10, w17, #1
	cmp	w10, w17
	b.hs	#288
	sub	w12, w17, #15
	orr	w10, wzr, #0x1
	ldr	x0, [x1, #16]
	cmp	w12, #1
	b.le	#204
	mov	w11, #16000                     // =0x3e80
	sub	w14, w17, w10
	cmp	w12, w10
	sub	w13, w14, #15
	csel	w13, wzr, w13, lt
	mov	w8, #16000                      // =0x3e80
	cmp	w13, w8
	csel	w13, w11, w13, hi
	add	w14, w13, w10
	nop
	nop
	add	x2, x1, w10, sxtw #3
	ldp	x13, x15, [x2, #16]
	add	x13, x0, x13
	ldr	x16, [x2, #32]
	add	x13, x13, x15
	ldr	x15, [x2, #40]
	add	x13, x13, x16
	ldr	x16, [x2, #48]
	add	x13, x13, x15
	ldr	x15, [x2, #56]
	add	x13, x13, x16
	ldr	x16, [x2, #64]
	add	x13, x13, x15
	ldr	x15, [x2, #72]
	add	x13, x13, x16
	ldr	x16, [x2, #80]
	add	x13, x13, x15
	ldr	x0, [x2, #88]
	add	x13, x13, x16
	ldr	x15, [x2, #96]
	add	x13, x13, x0
	ldr	x16, [x2, #104]
	add	x13, x13, x15
	ldr	x0, [x2, #112]
	add	x13, x13, x16
	ldr	x15, [x2, #120]
	add	x13, x13, x0
	ldr	x16, [x2, #128]
	add	x13, x13, x15
	ldr	x0, [x2, #136]
	add	x13, x13, x16
	add	w10, w10, #16
	add	x0, x13, x0
	cmp	w10, w14
	b.lt	#-136
	ldr	x13, [x28, #48]
	ldr	wzr, [x13]
	cmp	w10, w12
	b.lt	#-192
	cmp	w10, w17
	b.ge	#28
	add	x11, x1, w10, sxtw #3
	ldr	x11, [x11, #16]
	add	w10, w10, #1
	add	x0, x0, x11
	cmp	w10, w17
	b.lt	#-20
	ldp	x29, x30, [sp, #32]
	add	sp, sp, #48
	ldr	x8, [x28, #40]
	cmp	sp, x8
	b.hi	#60
	ret
